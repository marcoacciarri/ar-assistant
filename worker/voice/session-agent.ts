import { Agent, type Connection, type ConnectionContext } from "agents";
import { withVoice, WorkersAIFluxSTT, WorkersAITTS, type VoiceTurnContext } from "agents/voice";
import { generateText, Output, streamText, type ModelMessage } from "ai";
import { z } from "zod";
import {
  CAMERA_AI_CONSENT_VERSION,
  MAX_TYPED_CHARS,
  VOICE_AI_CONSENT_VERSION,
  clientMessageSchema,
  type Plan,
} from "../../contracts";
import { TenantDb } from "../db/tenant-db";
import { dailyLimits, type LimitVars } from "../limits";
import { isStepCommand, parseVoiceCommand, speakStep, stepPlan, type VoiceCommand } from "../../contracts/voice-commands";
import { PLANNER_PROMPT, planPrompt, systemPrompt, voiceModel } from "./model";

/**
 * The model is given the last 20 lines as context, and this object keeps at most 40 in
 * its own storage (the library's default is 1000); the full text lives in D1.
 */
// browserConsole makes the library report its own content-free events (audio received,
// playback started/stopped, interruptions) to the page, where useVoiceDiagnostics records them.
const VoiceAgent = withVoice(Agent, { historyLimit: 20, maxMessageCount: 40, diagnostics: { browserConsole: true } });

type Owner = { tenantId: string; userId: string; sessionId: string };

/** One Durable Object per work session. Its name carries who owns it; see sessionAgentName. */
export const sessionAgentName = ({ tenantId, userId, sessionId }: Owner) => `t:${tenantId}:u:${userId}:s:${sessionId}`;

function ownerFromName(name: string): Owner {
  const match = /^t:(.+):u:(.+):s:(.+)$/.exec(name);
  if (!match) throw new Error("SessionAgent started with an unexpected name");
  return { tenantId: match[1]!, userId: match[2]!, sessionId: match[3]! };
}

type VoiceEnv = Cloudflare.Env & { VOICE_MODEL?: string } & LimitVars;

/** What the planning call must return. jobKnown false means "nothing to plan": ask the person instead. */
const plannedJobSchema = z.object({
  jobKnown: z.boolean().describe("false if the conversation does not say what job to plan"),
  title: z.string().describe("Short name of the job, a few words"),
  steps: z.array(z.string()).describe("The steps in order, one short spoken sentence each; empty if jobKnown is false"),
});

/**
 * The longest text message the page may send, other than a camera picture. Typed questions
 * are limited to MAX_TYPED_CHARS on the page; this leaves room for the JSON around them.
 */
const MAX_TEXT_MESSAGE_CHARS = MAX_TYPED_CHARS * 4;
const FRAME_PREFIX = '{"type":"frame"';

/** How long a question waits for the page's picture before it is answered without one. */
const FRAME_WAIT_MS = 1500;

/** Once today's voice time is used up, how long the assistant gets to say so before the server ends the call itself. */
const LIMIT_GOODBYE_MS = 9000;
const VOICE_LIMIT_TEXT = "That is all of today's talking time for this account. Your steps still work, and you can type.";
const ANSWERS_LIMIT_TEXT = "You have used all of today's answers for this account. Your steps still work. Ask me again tomorrow.";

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

  /**
   * The voice library reads typed questions itself, before any code in this class sees
   * them, and accepts any length. So over-long text is dropped here, in front of it;
   * only a camera picture may be big (its own limit is in frameMessageSchema).
   */
  constructor(ctx: DurableObjectState, env: VoiceEnv) {
    super(ctx, env);
    const handle = this.onMessage.bind(this);
    this.onMessage = (connection: Connection, message: unknown) => {
      if (typeof message === "string" && message.length > MAX_TEXT_MESSAGE_CHARS && !message.startsWith(FRAME_PREFIX)) return;
      return handle(connection, message as never);
    };
  }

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
    await this.allowed();
  }

  /**
   * May this session be used right now? The Worker checked login and ownership when the
   * connection opened; consent can be withdrawn and the session can expire while it stays
   * open, so this is asked again before every call and every turn. It also makes sure this
   * object deletes its own copy of the conversation when the session expires, whether the
   * person spoke or only typed.
   */
  private async allowed(): Promise<boolean> {
    const [consent, session] = await Promise.all([
      this.tenantDb.consentVersion("voice-ai"),
      this.tenantDb.getWorkSession(this.owner.sessionId),
    ]);
    if (!session) return false;
    if ((await this.getSchedules()).length === 0) await this.schedule(new Date(session.expiresAt), "expire");
    return consent === VOICE_AI_CONSENT_VERSION && session.expiresAt > Date.now();
  }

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
    const parsed = clientMessageSchema.safeParse(data);
    if (!parsed.success) return;
    // Kept on the connection, not in this object's memory, which is lost whenever it sleeps between messages.
    if (parsed.data.type === "camera") connection.setState({ cameraOn: parsed.data.on });
    else this.frameWaiters.get(`${connection.id}:${parsed.data.id}`)?.(decodeJpeg(parsed.data.jpeg));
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

  /** How often a running call's time is added to the day's total. A crash loses at most this much. */
  meterEveryMs = 15_000;
  /** Running calls, by connection id: since when the time has not been counted yet. */
  private meters = new Map<string, { since: number; timer: ReturnType<typeof setInterval>; goodbye?: ReturnType<typeof setTimeout> }>();

  private limitReached(connection: Connection, what: "voice" | "answers", goodbye = false) {
    connection.send(JSON.stringify({ type: "limit_reached", what, goodbye }));
  }

  async beforeCallStart(connection: Connection) {
    const limit = dailyLimits(this.env).voiceSeconds;
    const [allowed, used] = await Promise.all([this.allowed(), this.tenantDb.usageToday()]);
    if (!allowed) return false;
    if (limit === null || used.voiceSeconds < limit) return true;
    this.limitReached(connection, "voice");
    return false;
  }

  onCallStart(connection: Connection) {
    this.stopMeter(connection);
    const timer = setInterval(() => this.ctx.waitUntil(this.chargeVoice(connection)), this.meterEveryMs);
    this.meters.set(connection.id, { since: Date.now(), timer });
  }

  onCallEnd(connection: Connection) {
    this.stopMeter(connection);
  }

  /** A connection that simply drops ends its call without onCallEnd. */
  onClose(connection: Connection) {
    this.stopMeter(connection);
  }

  private stopMeter(connection: Connection) {
    const meter = this.meters.get(connection.id);
    if (!meter) return;
    clearInterval(meter.timer);
    clearTimeout(meter.goodbye ?? null);
    this.meters.delete(connection.id);
    this.ctx.waitUntil(this.countVoice(meter));
  }

  /** Adds the time since the last count to today's total. If the database fails, the time stays owed for the next count. */
  private async countVoice(meter: { since: number }): Promise<number> {
    const { since } = meter;
    const now = Date.now();
    meter.since = now;
    try {
      return await this.tenantDb.addVoiceSeconds(Math.max(1, Math.round((now - since) / 1000)), now);
    } catch (error) {
      meter.since = since;
      console.error(JSON.stringify({ event: "voice.meter_failed", message: String(error).slice(0, 200) }));
      return 0;
    }
  }

  /** Counts a running call's time and, once today's is used up, says so aloud and ends the call. */
  private async chargeVoice(connection: Connection) {
    const meter = this.meters.get(connection.id);
    if (!meter) return;
    const total = await this.countVoice(meter);
    const limit = dailyLimits(this.env).voiceSeconds;
    // The call may have ended, or its goodbye begun, while the total was being fetched.
    if (limit === null || total < limit || meter.goodbye || this.meters.get(connection.id) !== meter) return;
    console.log(JSON.stringify({ event: "voice.daily_limit" }));
    // The page ends the call after the goodbye; this makes sure of it whatever the page does.
    meter.goodbye = setTimeout(() => this.forceEndCall(connection), LIMIT_GOODBYE_MS);
    try {
      this.limitReached(connection, "voice", true);
      await this.speak(connection, VOICE_LIMIT_TEXT);
    } catch {
      // The connection or the speech service is gone; the call still ends.
    }
  }

  /** Logged so that "the assistant keeps cutting itself off" shows up in the logs. */
  onInterrupt(_connection: Connection) {
    console.log(JSON.stringify({ event: "voice.interrupt" }));
  }

  async expire() {
    await this.destroy();
  }

  /** Tell the person's screen what the plan is now, so the step card follows the voice. */
  private showPlan(connection: Connection, plan: Plan | null) {
    connection.send(JSON.stringify({ type: "plan", plan }));
  }

  /**
   * Acts on a spoken command without the AI model and returns what to say back.
   * `plan` is non-null for every step command (the recogniser only returns them then).
   */
  private async runCommand(command: Exclude<VoiceCommand, { kind: "make-plan" }>, plan: Plan | null, connection: Connection): Promise<string> {
    const db = this.tenantDb;
    const { sessionId } = this.owner;
    if (command.kind === "camera") {
      connection.send(JSON.stringify({ type: "camera_request", on: command.on }));
      return command.on ? "Turning the camera on." : "Camera off.";
    }
    if (command.kind === "end-session") {
      connection.send(JSON.stringify({ type: "end_request" }));
      return "Ending the session. Goodbye.";
    }
    if (!plan) return "There are no steps yet. Ask me to walk you through the job.";
    if (command.kind === "drop-plan") {
      await db.deletePlan(sessionId);
      this.showPlan(connection, null);
      return "Okay, I have cleared the steps.";
    }

    if (!isStepCommand(command)) return "";
    const moved = stepPlan(plan, command);
    if (moved.plan.current !== plan.current || moved.plan.done !== plan.done) {
      await db.setPlanProgress(sessionId, moved.plan.current, moved.plan.done);
      this.showPlan(connection, moved.plan);
    }
    return moved.say;
  }

  /**
   * Writes a step-by-step plan from the conversation, saves it, shows it, and reads
   * out step one. Speech starts at once with a short line, because writing the plan
   * takes the model a few seconds.
   */
  private async *makePlan(messages: ModelMessage[], context: VoiceTurnContext, modelProvider: string): AsyncGenerator<string> {
    const db = this.tenantDb;
    const { sessionId } = this.owner;
    const opening = "Okay, let me lay out the steps. ";
    yield opening;
    let rest: string;
    try {
      const { output } = await generateText({
        model: voiceModel(this.env.AI, modelProvider, this.env.VOICE_MODEL),
        system: PLANNER_PROMPT,
        messages,
        output: Output.object({ schema: plannedJobSchema }),
        maxOutputTokens: 600,
        abortSignal: context.signal,
      });
      const steps = output.steps.map((step) => step.trim().slice(0, 240)).filter(Boolean).slice(0, 12);
      if (!output.jobKnown || steps.length < 2) {
        rest = "I am not sure which job you mean. Tell me what you are doing, then ask me to walk you through it.";
      } else {
        const title = output.title.trim().slice(0, 120) || "Steps";
        await db.savePlan(sessionId, title, steps);
        const plan: Plan = { title, steps, current: 0, done: false };
        this.showPlan(context.connection, plan);
        rest = `There are ${steps.length} steps, now on your screen. Say next when you have done one. ${speakStep(plan, 0)}`;
      }
    } catch (error) {
      if (context.signal.aborted) return;
      console.error(JSON.stringify({ event: "voice.plan_error", message: String(error).slice(0, 200) }));
      rest = "Sorry, I could not put the steps together. Please ask me again.";
    }
    this.ctx.waitUntil(db.addTranscriptEntry(sessionId, "assistant", opening + rest));
    yield rest;
  }

  async onTurn(transcript: string, context: VoiceTurnContext) {
    const startedAt = Date.now();
    let firstTextAt = 0;
    const db = this.tenantDb;
    const { sessionId } = this.owner;
    const [allowed, plan] = await Promise.all([this.allowed(), db.getPlan(sessionId)]);
    // Agreement withdrawn or session expired since this connection opened: nothing is stored or sent to the AI.
    if (!allowed) return "This session can no longer be used. Please start a new one.";

    // Spoken commands ("next", "camera on") are acted on directly: instant, and never misheard by a model.
    const command = parseVoiceCommand(transcript, plan);
    if (command && command.kind !== "make-plan") {
      this.ctx.waitUntil(db.addTranscriptEntry(sessionId, "user", transcript));
      const reply = await this.runCommand(command, plan, context.connection);
      console.log(JSON.stringify({ event: "voice.turn", model: "command", command: command.kind, totalMs: Date.now() - startedAt }));
      this.ctx.waitUntil(db.addTranscriptEntry(sessionId, "assistant", reply));
      return reply;
    }

    // Sight needs the camera on, the person's separate OK for it, and a picture arriving in time.
    const wantsPicture = (context.connection.state as { cameraOn?: boolean } | null)?.cameraOn === true;
    const [claimed, settings, cameraConsent, picture] = await Promise.all([
      db.claimAnswer(dailyLimits(this.env).answers),
      db.settings(),
      wantsPicture ? db.consentVersion("camera-ai") : null,
      wantsPicture ? this.takePicture(context.connection) : null,
    ]);
    // Today's answers are used up: nothing goes to the AI, and nothing is stored.
    if (!claimed) {
      this.limitReached(context.connection, "answers");
      return ANSWERS_LIMIT_TEXT;
    }
    this.ctx.waitUntil(db.addTranscriptEntry(sessionId, "user", transcript));
    const photo = cameraConsent === CAMERA_AI_CONSENT_VERSION ? picture : null;
    const pictureMs = Date.now() - startedAt;
    const modelProvider = settings?.modelProvider ?? "claude";
    const messages: ModelMessage[] = [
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
    ];

    if (command) {
      console.log(JSON.stringify({ event: "voice.turn", model: "planner", photoBytes: photo?.byteLength ?? 0 }));
      return this.makePlan(messages, context, modelProvider);
    }

    const result = streamText({
      model: voiceModel(this.env.AI, modelProvider, this.env.VOICE_MODEL),
      system: systemPrompt(photo ? "seeing" : wantsPicture && cameraConsent === CAMERA_AI_CONSENT_VERSION ? "no-picture" : "blind") + planPrompt(plan),
      messages,
      maxOutputTokens: 300,
      abortSignal: context.signal,
      onError: ({ error }) => console.error(JSON.stringify({ event: "voice.model_error", message: String(error).slice(0, 200) })),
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
        if (text.trim()) this.ctx.waitUntil(db.addTranscriptEntry(sessionId, "assistant", text));
      },
    });
    return result.stream;
  }
}
