"use server";

import { revalidatePath } from "next/cache";
import { getSessionRole } from "@/features/auth/session";
import { canEditQuickReplies } from "./quickReplies";
import { apiDelete, apiPatch, apiPost } from "@/lib/serverApi";
import { MAX_QUICK_REPLY_BODY, QUICK_REPLY_SHORTCUT, normalizeShortcut, type QuickReply } from "./quickReplies";

/**
 * Cadastro das mensagens rápidas (2026-12-07) — ADMIN e EDITOR ("Editor pode
 * criar e Atendente pode visualizar"). O backend confere tudo de novo (DTO + RolesGuard); aqui é
 * a segunda porta, porque server action é endereço público.
 */

export type QuickReplyResult = { ok: true; reply?: QuickReply } | { ok: false; message: string };
export type QuickReplyInput = { shortcut: string; body: string };

const ID = /^[A-Za-z0-9_-]{1,100}$/;

async function guard(): Promise<string | null> {
  const role = await getSessionRole();
  if (role === null) return "Sua sessão expirou. Entre de novo.";
  if (!canEditQuickReplies(role)) return "Só admin e editor cadastram mensagens rápidas.";
  return null;
}

function clean(input: QuickReplyInput): { body: QuickReplyInput } | { message: string } {
  const shortcut = normalizeShortcut(String(input?.shortcut ?? ""));
  if (!QUICK_REPLY_SHORTCUT.test(shortcut)) {
    return { message: 'O atalho tem de 1 a 30 caracteres: letras sem acento, números, "-" ou "_".' };
  }
  const body = String(input?.body ?? "").replace(/\r\n?/g, "\n").trim();
  if (body.length < 1 || body.length > MAX_QUICK_REPLY_BODY) {
    return { message: `O texto tem de 1 a ${MAX_QUICK_REPLY_BODY} caracteres.` };
  }
  return { body: { shortcut, body } };
}

function done(reply?: QuickReply): QuickReplyResult {
  // A tela de chats lê a lista no servidor: sem invalidar, o atalho novo não chegaria.
  revalidatePath("/admin/chats");
  return { ok: true, reply };
}

export async function createQuickReplyAction(input: QuickReplyInput): Promise<QuickReplyResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };
  const checked = clean(input);
  if ("message" in checked) return { ok: false, message: checked.message };
  const result = await apiPost<QuickReply>("/admin/support/quick-replies", checked.body);
  if (!result.ok) return { ok: false, message: result.message ?? "Não foi possível criar. Tente de novo." };
  return done(result.data);
}

export async function updateQuickReplyAction(id: string, input: QuickReplyInput): Promise<QuickReplyResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };
  // O id vai para o CAMINHO: formato fechado, nada de `../`.
  if (typeof id !== "string" || !ID.test(id)) return { ok: false, message: "Mensagem rápida inválida." };
  const checked = clean(input);
  if ("message" in checked) return { ok: false, message: checked.message };
  const result = await apiPatch<QuickReply>(`/admin/support/quick-replies/${encodeURIComponent(id)}`, checked.body);
  if (!result.ok) return { ok: false, message: result.message ?? "Não foi possível salvar. Tente de novo." };
  return done(result.data);
}

export async function deleteQuickReplyAction(id: string): Promise<QuickReplyResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };
  if (typeof id !== "string" || !ID.test(id)) return { ok: false, message: "Mensagem rápida inválida." };
  const result = await apiDelete<{ deleted: boolean }>(`/admin/support/quick-replies/${encodeURIComponent(id)}`);
  if (!result.ok) return { ok: false, message: result.message ?? "Não foi possível excluir. Tente de novo." };
  return done();
}
