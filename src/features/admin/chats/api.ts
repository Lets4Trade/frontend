import { fetchWithSession } from "@/lib/browserSession";
import type { CustomerNotes, StaffConversation, StaffMessage } from "./types";

/**
 * Escritas do painel de atendimento, pelo NAVEGADOR direto ao backend.
 *
 * Não são server actions: responder precisa ser imediato e a tela já está
 * ligada ao socket — uma ida ao servidor do Next e de volta só somaria latência.
 * Quem autoriza é o `RolesGuard` do backend, como em toda rota `/admin/`.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";
const HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  "x-pt-surface": "client",
};

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetchWithSession(`${API_URL}/admin/support${path}`, {
    ...init,
    headers: HEADERS,
  });
  const body = (await response.json().catch(() => null)) as { data?: T; message?: unknown } | null;
  if (!response.ok) {
    throw new Error(
      typeof body?.message === "string" && response.status < 500
        ? body.message
        : "Não foi possível completar agora.",
    );
  }
  return body?.data as T;
}

export function replyAsStaff(conversationId: string, body: string) {
  return call<{ conversation: StaffConversation; message: StaffMessage }>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
}

/** Imagem como SUPORTE (2026-12-01): multipart, sem `content-type` à mão. */
export async function sendStaffImage(conversationId: string, file: File, caption = "") {
  const form = new FormData();
  form.append("image", file);
  if (caption.trim()) form.append("caption", caption.trim());
  const response = await fetchWithSession(
    `${API_URL}/admin/support/conversations/${encodeURIComponent(conversationId)}/images`,
    { method: "POST", headers: { accept: "application/json", "x-pt-surface": "client" }, body: form },
  );
  const body = (await response.json().catch(() => null)) as
    | { data?: { conversation: StaffConversation; message: StaffMessage }; message?: unknown }
    | null;
  if (!response.ok || !body?.data) {
    throw new Error(
      typeof body?.message === "string" && response.status < 500 ? body.message : "Imagem não enviada.",
    );
  }
  return body.data;
}

/** Endereço da imagem de uma mensagem (rota da equipe, com a sessão no cookie). */
export function staffChatImageUrl(conversationId: string, messageId: string): string {
  return `${API_URL}/admin/support/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/image`;
}

export function updateConversation(
  conversationId: string,
  patch: { status?: "ABERTA" | "FECHADA"; assigneeId?: string | null },
) {
  return call<StaffConversation>(`/conversations/${encodeURIComponent(conversationId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

/** Observações do cliente da conversa (2026-10-27). Vazio apaga. */
export function saveCustomerNotes(conversationId: string, notes: string) {
  return call<CustomerNotes>(`/conversations/${encodeURIComponent(conversationId)}/customer-notes`, {
    method: "PUT",
    body: JSON.stringify({ notes }),
  });
}

/**
 * Quantas conversas esperam a equipe (2026-10-28) — o ponto de "Chats" no menu.
 * Ver `chatUnread.ts`.
 */
export async function getStaffUnreadCount(): Promise<number> {
  const data = await call<{ count?: unknown }>("/conversations/unread", { method: "GET" });
  return typeof data?.count === "number" && data.count > 0 ? data.count : 0;
}
