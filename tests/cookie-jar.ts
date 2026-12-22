import app from "../worker/index";

export const ORIGIN = "http://localhost";

/** Calls the Worker and keeps cookies between calls, like a browser tab. Each test file adds its own steps on top. */
export class CookieJar<WorkerEnv extends object> {
  private cookies = new Map<string, string>();
  constructor(protected readonly workerEnv: WorkerEnv) {}

  async fetch(url: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("Origin", ORIGIN);
    if (this.cookies.size) headers.set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    if (init.body) headers.set("Content-Type", "application/json");
    const res = await app.request(url, { ...init, headers }, this.workerEnv);
    for (const cookie of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = cookie.split(";");
      const [name = "", ...value] = pair.split("=");
      if (attrs.some((a) => /max-age=0/i.test(a))) this.cookies.delete(name.trim());
      else this.cookies.set(name.trim(), value.join("="));
    }
    return res;
  }
}
