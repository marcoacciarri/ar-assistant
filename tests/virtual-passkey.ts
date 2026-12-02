// A software passkey for tests: does what a phone's fingerprint/face passkey does,
// so sign-up and sign-in can be exercised end to end without a real device.

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const sha256 = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));

// Just enough CBOR (the binary format passkeys use) for small ints, bytes, text and maps.
type Cbor = number | string | Uint8Array | Map<number | string, Cbor>;
function head(major: number, n: number) {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 256) return Uint8Array.of((major << 5) | 24, n);
  return Uint8Array.of((major << 5) | 25, n >> 8, n & 0xff);
}
function cbor(value: Cbor): Uint8Array {
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return concat(head(3, enc.encode(value).length), enc.encode(value));
  if (value instanceof Uint8Array) return concat(head(2, value.length), value);
  return concat(head(5, value.size), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)]));
}

/** WebCrypto signs as r||s; passkeys send the same two numbers in DER form. */
function toDer(raw: Uint8Array) {
  const int = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    const trimmed = bytes.subarray(i);
    const body = trimmed[0]! & 0x80 ? concat(Uint8Array.of(0), trimmed) : trimmed;
    return concat(Uint8Array.of(0x02, body.length), body);
  };
  const body = concat(int(raw.subarray(0, 32)), int(raw.subarray(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

const FLAGS = { userPresent: 0x01, userVerified: 0x04, hasCredential: 0x40 };

export class VirtualPasskey {
  private keys!: CryptoKeyPair;
  private counter = 0;
  readonly id = b64url(crypto.getRandomValues(new Uint8Array(16)));
  userHandle = "";

  constructor(
    private readonly origin: string,
    private readonly rpId = new URL(origin).hostname,
  ) {}

  private clientData(type: string, challenge: string) {
    return enc.encode(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }

  private async authData(flags: number, extra = new Uint8Array()) {
    const counter = new Uint8Array(4);
    new DataView(counter.buffer).setUint32(0, ++this.counter);
    return concat(await sha256(enc.encode(this.rpId)), Uint8Array.of(flags), counter, extra);
  }

  /** Answer a "create a passkey" request from the server. */
  async register(options: { challenge: string; user: { id: string } }) {
    this.keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    this.userHandle = options.user.id;
    const jwk = (await crypto.subtle.exportKey("jwk", this.keys.publicKey)) as JsonWebKey;
    const publicKey = cbor(new Map<number, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, fromB64url(jwk.x!)], [-3, fromB64url(jwk.y!)]]));
    const credentialId = fromB64url(this.id);
    const authData = await this.authData(
      FLAGS.userPresent | FLAGS.userVerified | FLAGS.hasCredential,
      concat(new Uint8Array(16), Uint8Array.of(0, credentialId.length), credentialId, publicKey),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      authenticatorAttachment: "platform",
      response: {
        clientDataJSON: b64url(this.clientData("webauthn.create", options.challenge)),
        attestationObject: b64url(cbor(new Map<string, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]))),
        transports: ["internal"],
      },
    };
  }

  /** Answer a "prove it is you" request from the server. */
  async signIn(options: { challenge: string }) {
    const clientData = this.clientData("webauthn.get", options.challenge);
    const authData = await this.authData(FLAGS.userPresent | FLAGS.userVerified);
    const signature = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.keys.privateKey, concat(authData, await sha256(clientData))),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      authenticatorAttachment: "platform",
      response: {
        clientDataJSON: b64url(clientData),
        authenticatorData: b64url(authData),
        signature: b64url(toDer(signature)),
        userHandle: this.userHandle,
      },
    };
  }
}
