const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:3001";

export class BackendError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "BackendError";
    this.status = status;
  }
}

export async function backendFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BACKEND_ORIGIN}${path}`, {
    ...init,
    cache: "no-store",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let message = `backend ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {}
    throw new BackendError(res.status, message);
  }
  return (await res.json()) as T;
}

export async function getProfile() {
  const data = await backendFetch<{ profile: { id: number; name: string; language: "ar" | "en"; salary: number; payDay: number } | null }>("/api/profile");
  return data.profile;
}
