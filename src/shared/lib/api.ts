import type { ZodType } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Same-origin call to the Worker. Throws ApiError unless the answer is a success; use it directly when there is no JSON to read. */
export async function apiResponse(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
  });
  if (!res.ok) throw new ApiError(res.status, `${init?.method ?? "GET"} ${path} failed (${res.status})`);
  return res;
}

/** Same-origin JSON call to the Worker; the response is validated against `schema`. */
export async function api<T>(path: string, schema: ZodType<T>, init?: RequestInit): Promise<T> {
  return schema.parse(await (await apiResponse(path, init)).json());
}
