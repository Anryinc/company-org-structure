export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let csrfToken: string | null = null;
let apiHandler: (<T>(path: string, init?: RequestInit) => Promise<T>) | null = null;

export function setCsrf(token: string | null): void {
  csrfToken = token;
}

export function setApiHandler(handler: (<T>(path: string, init?: RequestInit) => Promise<T>) | null): void {
  apiHandler = handler;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (apiHandler) return apiHandler<T>(path, init);
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && csrfToken) headers.set("x-csrf-token", csrfToken);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "NETWORK", "Нет связи с сервером");
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const body = (data ?? {}) as { error?: string; message?: string; details?: unknown };
    throw new ApiError(response.status, body.error ?? "ERROR", body.message ?? "Ошибка запроса", body.details ?? data);
  }
  return data as T;
}
