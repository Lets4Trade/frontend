/**
 * Recuperar senha (2026-12-01) — o backend já tinha o fluxo inteiro; faltava a
 * tela (`/esqueci-minha-senha` dava 404).
 *
 *   1. `POST /auth/forgot-password`     → manda o código de 6 dígitos por e-mail.
 *      Resposta GENÉRICA, exista ou não a conta (anti-enumeração).
 *   2. `POST /auth/verify-reset-code`   → troca o código por um token de 30 min.
 *      5 tentativas por código; o servidor tem teto por hora.
 *   3. `POST /auth/reset-password`      → grava a senha nova com o token e derruba
 *      as sessões antigas (`passwordChangedAt`).
 *
 * `resend-reset-code` reenvia (1 por minuto por conta no servidor).
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";
const HEADERS = { "Content-Type": "application/json", "x-pt-surface": "client" } as const;

export class ResetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResetError";
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  if (API_URL === "") throw new ResetError("Serviço indisponível no momento.");

  let response: Response;
  try {
    response = await fetch(`${API_URL}/auth/${path}`, {
      method: "POST",
      headers: HEADERS,
      credentials: "include",
      body: JSON.stringify(body),
    });
  } catch {
    throw new ResetError("Sem conexão. Tente de novo em instantes.");
  }

  let data: { message?: unknown; token?: unknown } | null = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 429) throw new ResetError("Muitas tentativas. Espere um pouco e tente de novo.");
  if (!response.ok) throw new ResetError(serverMessage(data?.message) ?? "Não deu certo. Tente de novo.");
  return data as T;
}

/** O filtro do backend manda `message` como texto ou lista (validação). */
function serverMessage(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return null;
}

export async function requestResetCode(email: string): Promise<void> {
  await post("forgot-password", { email });
}

export async function resendResetCode(email: string): Promise<void> {
  await post("resend-reset-code", { email });
}

export async function verifyResetCode(email: string, code: string): Promise<string> {
  const data = await post<{ token?: unknown }>("verify-reset-code", { email, code });
  if (typeof data?.token !== "string") throw new ResetError("Não deu certo. Peça um novo código.");
  return data.token;
}

export async function resetPassword(token: string, password: string): Promise<void> {
  await post("reset-password", { token, password });
}
