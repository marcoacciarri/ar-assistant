import { Agent, type Connection, type ConnectionContext } from "agents";
import { withVoice, WorkersAIFluxSTT, WorkersAITTS, type VoiceTurnContext } from "agents/voice";
import { streamText } from "ai";
import { CAMERA_AI_CONSENT_VERSION, cameraStateMessageSchema, frameMessageSchema } from "../../contracts";
import { TenantDb } from "../db/tenant-db";
import { systemPrompt, voiceModel } from "./model";

/** Keeps the last 20 lines as context for the model; the full text lives in D1. */
// browserConsole makes the library report its own content-free events (audio received,
// playback started/stopped, interruptions) to the page, where useVoiceDiagnostics records them.
const VoiceAgent = withVoice(Agent, { historyLimit: 20, diagnostics: { browserConsole: true } });

type Owner = { tenantId: string; userId: string; sessionId: string };

/** One Durable Object per work session. Its name carries who owns it; see sessionAgentName. */
export const sessionAgentName = ({ tenantId, userId, sessionId }: Owner) => `t:${tenantId}:u:${userId}:s:${sessionId}`;

function ownerFromName(name: string): Owner {
  const match = /^t:(.+):u:(.+):s:(.+)$/.exec(name);
  if (!match) throw new Error("SessionAgent started with an unexpected name");
  return { tenantId: match[1]!, userId: match[2]!, sessionId: match[3]! };
}

type VoiceEnv = Cloudflare.Env & { VOICE_MODEL?: string };

/** How long a question waits for the page's picture before it is answered without one. */
const FRAME_WAIT_MS = 1500;

/** Base64 from the page → bytes, only if it really is a JPEG (starts FF D8 FF). */
function decodeJpeg(base64: string | null): Uint8Array | null {
  if (!base64) return null;
  try {
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
  } catch {
    return null;
  }
}

/**
 * The live conversation for one work session: hears the person (speech to text),
 * asks the model, and speaks the answer. Audio is processed as it streams and is
 * never stored; only the text of each line is saved, under the tenant's retention.
 */
export class SessionAgent extends VoiceAgent<VoiceEnv> {
  // The name holds internal ids, so do not send it to the browser.
  static options = { sendIdentityOnConnect: false };

  // How sure the speech model must be that the person has finished before the assistant
  // answers. At the default (0.7) a two-second pause mid-sentence ended the turn, and
  // the rest of the sentence then cut the assistant off. People think aloud while working.
  transcriber = new WorkersAIFluxSTT(this.env.AI, { eotThreshold: 0.85 });
  tts = new WorkersAITTS(this.env.AI);

  private get owner() {
    return ownerFromName(this.name);
  }
  private get tenantDb() {
    return new TenantDb(this.env.DB, this.owner.tenantId, this.owner.userId);
  }

  /**
   * A phone that loses signal never says goodbye, so its old connection lingers here
   * as "in a call". When the phone comes back it reconnects under the same id, and the
   * voice library would ignore its request to start listening again as a duplicate:
   * the screen says "listening" but nothing is heard. So a returning connection first
   * ends whatever its previous self left behind.
   */
  async onConnect(connection: Connection, ctx: ConnectionContext) {
    for (const other of this.getConnections()) {
      if (other.id === connection.id && other !== connection) other.close(1000, "replaced by a newer connection");
    }
    this.forceEndCall(connection);
    await super.onConnect(connection, ctx);
  }

  /** Connections whose page says its camera is on. In memory only; the page repeats it on reconnect. */
  private cameraOn = new Set<string>();
  /** Questions waiting for the page to send a picture, by request id. */
  private frameWaiters = new Map<string, (jpeg: Uint8Array | null) => void>();

  /** Camera messages from the page. Everything voice-related is handled by the library before this. */
  onMessage(connection: Connection, message: unknown) {
    if (typeof message !== "string") return;
    let data: unknown;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    const camera = cameraStateMessageSchema.safeParse(data);
    if (camera.success) {
      if (camera.data.on) this.cameraOn.add(connection.id);
      else this.cameraOn.delete(connection.id);
      return;
    }
    const frame = frameMessageSchema.safeParse(data);
    if (frame.success) this.frameWaiters.get(`${connection.id}:${frame.data.id}`)?.(decodeJpeg(frame.data.jpeg));
  }

  onClose(connection: Connection) {
    this.cameraOn.delete(connection.id);
  }

  /**
   * Ask the page for one picture of what the camera sees right now. The picture lives
   * only in memory for this one answer: it is not saved, logged or kept for the next turn.
   * A page that does not answer in time simply gets an answer without sight.
   */
  private takePicture(connection: Connection): Promise<Uint8Array | null> {
    const id = crypto.randomUUID();
    const key = `${connection.id}:${id}`;
    return new Promise((resolve) => {
      const done = (jpeg: Uint8Array | null) => {
        clearTimeout(timer);
        this.frameWaiters.delete(key);
        resolve(jpeg);
      };
      const timer = setTimeout(() => done(null), FRAME_WAIT_MS);
      this.frameWaiters.set(key, done);
      connection.send(JSON.stringify({ type: "frame_request", id }));
    });
  }

  /** The Worker has already checked login and ownership; re-check consent and expiry here. */
  async beforeCallStart(_connection: Connection) {
    const [consent, session] = await Promise.all([
      this.tenantDb.consentVersion("voice-ai"),
      this.tenantDb.getWorkSession(this.owner.sessionId),
    ]);
    if (consent === null || !session || session.expiresAt <= Date.now()) return false;
    // Delete this object's own copy of the conversation when the session expires.
    if ((await this.getSchedules()).length === 0) await this.schedule(new Date(session.expiresAt), "expire");
    return true;
  }

  /** Logged so that "the assistant keeps cutting itself off" shows up in the logs. */
  onInterrupt(_connection: Connection) {
    console.log(JSON.stringify({ event: "voice.interrupt" }));
  }

  async expire() {
    await this.destroy();
  }

  async onTurn(transcript: string, context: VoiceTurnContext) {
    const startedAt = Date.now();
    let firstTextAt = 0;
    const db = this.tenantDb;
    // Sight needs the camera on, the person's separate OK for it, and a picture arriving in time.
    const wantsPicture = this.cameraOn.has(context.connection.id);
    const [settings, cameraConsent, picture] = await Promise.all([
      db.settings(),
      wantsPicture ? db.consentVersion("camera-ai") : null,
      wantsPicture ? this.takePicture(context.connection) : null,
    ]);
    const photo = cameraConsent === CAMERA_AI_CONSENT_VERSION ? picture : null;
    const pictureMs = Date.now() - startedAt;
    this.ctx.waitUntil(db.addTranscriptEntry(this.owner.sessionId, "user", transcript));

    const result = streamText({
      model: voiceModel(this.env.AI, settings?.modelProvider ?? "claude", this.env.VOICE_MODEL),
      system: systemPrompt(photo !== null),
      messages: [
        ...context.messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        {
          role: "user" as const,
          content: photo
            ? [
                { type: "text" as const, text: transcript },
                { type: "image" as const, image: photo, mediaType: "image/jpeg" },
              ]
            : transcript,
        },
      ],
      maxOutputTokens: 300,
      abortSignal: context.signal,
      onError: ({ error }) => console.error(JSON.stringify({ event: "voice.model_error", message: String(error) })),
      onChunk: ({ chunk }) => {
        if (!firstTextAt && chunk.type === "text-delta") firstTextAt = Date.now();
      },
      onFinish: ({ text, providerMetadata }) => {
        // Which model really answered (the fallback may have stepped in). Never the words.
        const model = String(providerMetadata?.cloudflare?.model ?? "unknown");
        // Timings, never content: how long until the model's first word, and in total.
        console.log(
          JSON.stringify({
            event: "voice.turn",
            model,
            firstTextMs: firstTextAt - startedAt,
            totalMs: Date.now() - startedAt,
            // Whether a picture went with the question, how big, and how long fetching it took. Never the picture.
            photoBytes: photo?.byteLength ?? 0,
            ...(wantsPicture ? { pictureMs } : {}),
          }),
        );
        // Tell the person's screen too, so it never claims one model while another answers.
        context.connection.send(JSON.stringify({ type: "answered_by", model, saw: photo !== null }));
        if (text.trim()) this.ctx.waitUntil(db.addTranscriptEntry(this.owner.sessionId, "assistant", text));
      },
    });
    return result.textStream;
  }
}
