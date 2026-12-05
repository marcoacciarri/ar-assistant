import { Agent, type Connection, type ConnectionContext } from "agents";
import { withVoice, WorkersAIFluxSTT, WorkersAITTS, type VoiceTurnContext } from "agents/voice";
import { streamText } from "ai";
import { TenantDb } from "../db/tenant-db";
import { SYSTEM_PROMPT, voiceModel } from "./model";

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
    const settings = await db.settings();
    this.ctx.waitUntil(db.addTranscriptEntry(this.owner.sessionId, "user", transcript));

    const result = streamText({
      model: voiceModel(this.env.AI, settings?.modelProvider ?? "claude", this.env.VOICE_MODEL),
      system: SYSTEM_PROMPT,
      messages: [
        ...context.messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        { role: "user" as const, content: transcript },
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
          JSON.stringify({ event: "voice.turn", model, firstTextMs: firstTextAt - startedAt, totalMs: Date.now() - startedAt }),
        );
        // Tell the person's screen too, so it never claims one model while another answers.
        context.connection.send(JSON.stringify({ type: "answered_by", model }));
        if (text.trim()) this.ctx.waitUntil(db.addTranscriptEntry(this.owner.sessionId, "assistant", text));
      },
    });
    return result.textStream;
  }
}
