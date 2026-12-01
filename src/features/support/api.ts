import { fetchWithSession } from "@/lib/browserSession";
import {
  toChatMessage,
  type ApiChatMessage,
  type ChatMessage,
  type ConversationSummary,
} from "./types";

/**
 * Chamadas do NAVEGADOR ao atendimento (`/api/v1/support`).
 *
 * `fetchWithSession` renova o token uma vez se voltar 401: o popup pode ficar
 * aberto por mais que os 15 minutos do access.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

const HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  "x-pt-surface": "client",
};

export class SupportError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SupportError";
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (API_URL === "") throw new SupportError(0, "Atendimento indisponível.");

  let response: Response;
  try {
    response = await fetchWithSession(`${API_URL}/support${path}`, {
      ...init,
      headers: { ...HEADERS, ...init.headers },
    });
  } catch {
    throw new SupportError(0, "Sem conexão. Tente de novo em instantes.");
  }

  if (response.status === 204) return undefined as T;

  let body: { data?: T; message?: unknown } | null = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    // A mensagem do backend só chega à tela quando é texto curto e legível
    // (ex.: o teto de conversas abertas). O resto vira genérico.
    const message =
      typeof body?.message === "string" && body.message.length < 200 && response.status < 500
        ? body.message
        : "Não foi possível completar agora. Tente de novo.";
    throw new SupportError(response.status, message);
  }

  return body?.data as T;
}

export type ConversationPage = {
  items: ConversationSummary[];
  total: number;
  page: number;
  limit: number;
};

export function listConversations(page = 1): Promise<ConversationPage> {
  return call<ConversationPage>(`/conversations?page=${page}&limit=20`);
}

export async function unreadCount(): Promise<number> {
  const data = await call<{ count?: number }>("/conversations/unread");
  return data?.count ?? 0;
}

export async function openConversation(
  id: string,
): Promise<{ conversation: ConversationSummary; messages: ChatMessage[] }> {
  const data = await call<{ conversation: ConversationSummary; messages?: ApiChatMessage[] }>(
    `/conversations/${encodeURIComponent(id)}`,
  );
  return { conversation: data.conversation, messages: (data.messages ?? []).map(toChatMessage) };
}

export async function createConversation(input: {
  subject: string;
  body: string;
  orderReference?: string;
}): Promise<{ conversation: ConversationSummary; message: ChatMessage }> {
  const data = await call<{ conversation: ConversationSummary; message: ApiChatMessage }>(
    "/conversations",
    { method: "POST", body: JSON.stringify(input) },
  );
  return { conversation: data.conversation, message: toChatMessage(data.message) };
}

/** Caminho alternativo ao socket — usado quando ele não está conectado. */
export async function sendMessageHttp(id: string, body: string): Promise<ChatMessage> {
  const data = await call<{ message: ApiChatMessage }>(
    `/conversations/${encodeURIComponent(id)}/messages`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  return toChatMessage(data.message);
}

/**
 * Imagem no chat (2026-12-01): multipart (`image` + `caption`). Sem
 * `content-type` à mão — o navegador põe o `boundary` do multipart.
 */
export async function sendImageHttp(id: string, file: File, caption = ""): Promise<ChatMessage> {
  if (API_URL === "") throw new SupportError(0, "Atendimento indisponível.");
  const form = new FormData();
  form.append("image", file);
  if (caption.trim()) form.append("caption", caption.trim());

  let response: Response;
  try {
    response = await fetchWithSession(`${API_URL}/support/conversations/${encodeURIComponent(id)}/images`, {
      method: "POST",
      headers: { accept: "application/json", "x-pt-surface": "client" },
      body: form,
    });
  } catch {
    throw new SupportError(0, "Sem conexão. Tente de novo em instantes.");
  }
  const body = (await response.json().catch(() => null)) as { data?: { message?: ApiChatMessage }; message?: unknown } | null;
  if (!response.ok || !body?.data?.message) {
    const text = typeof body?.message === "string" ? body.message : "Imagem não enviada. Tente de novo.";
    throw new SupportError(response.status, response.status === 429 ? "Muitas imagens seguidas. Espere um minuto." : text);
  }
  return toChatMessage(body.data.message);
}

/** Endereço da imagem de uma mensagem da conversa DO CLIENTE (cookie da sessão). */
export function chatImageUrl(conversationId: string, messageId: string): string {
  return `${API_URL}/support/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/image`;
}

/**
 * O cliente encerra a conversa (2026-10-20). Volta o resumo já FECHADO e a
 * linha "Conversa encerrada pelo cliente." — nula quando já estava encerrada.
 * Escrever de novo reabre.
 */
export async function closeConversation(
  id: string,
): Promise<{ conversation: ConversationSummary; message: ChatMessage | null }> {
  const data = await call<{ conversation: ConversationSummary; message?: ApiChatMessage | null }>(
    `/conversations/${encodeURIComponent(id)}/close`,
    { method: "POST" },
  );
  return { conversation: data.conversation, message: data.message ? toChatMessage(data.message) : null };
}

export async function markRead(id: string): Promise<void> {
  await call<void>(`/conversations/${encodeURIComponent(id)}/read`, { method: "POST" });
}

/** Pedidos da pessoa, para o campo opcional "sobre qual pedido". */
export async function listRecentOrders(): Promise<{ reference: string; label: string }[]> {
  if (API_URL === "") return [];
  try {
    const response = await fetchWithSession(`${API_URL}/orders?page=1&limit=20`, {
      headers: HEADERS,
    });
    if (!response.ok) return [];
    // Cada pedido traz os itens (2026-10-16): o rótulo é o 1º produto e quantos mais.
    const body = (await response.json()) as {
      data?: { items?: { reference: string; items?: { productName?: string }[] }[] };
    };
    return (body.data?.items ?? []).map((order) => {
      const names = (order.items ?? []).map((item) => item.productName).filter(Boolean);
      const label = names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
      return { reference: order.reference, label: label ? `${order.reference} · ${label}` : order.reference };
    });
  } catch {
    return [];
  }
}
