import { ROLE_RANK, isPanelRole, type SessionRole } from "@/features/admin/permissions";

/**
 * Mensagens rápidas do chat da equipe (2026-12-07, pedido do usuário: "igual no
 * WhatsApp, o admin configura /obg e quando o atendente digita sai 'Obrigado
 * por contar conosco'"). Módulo PURO: o campo de resposta usa para achar o
 * "/atalho" que está sendo digitado e trocar pelo texto.
 *
 * O texto entra NO CAMPO, não é enviado sozinho: o atendente ainda revisa e
 * aperta Enter — igual ao WhatsApp Business.
 */

export type QuickReply = {
  id: string;
  shortcut: string;
  body: string;
  /**
   * Imagem anexada (2026-12-07): versão curta que muda a cada imagem nova (fura
   * o cache do navegador); `null`/ausente = só texto.
   */
  image?: string | null;
};

/** Versão de imagem que o backend manda (8 primeiros caracteres do uuid). */
const IMAGE_VERSION = /^[0-9a-f-]{1,8}$/;

export function readQuickReplyImage(value: unknown): string | null {
  return typeof value === "string" && IMAGE_VERSION.test(value) ? value : null;
}

/** Espelha `quick-replies.rules.ts` do backend. */
export const QUICK_REPLY_SHORTCUT = /^[a-z0-9_-]{1,30}$/;
export const MAX_QUICK_REPLY_BODY = 2000;

/** "  /OBG " → "obg": a barra é de quem digita, não do atalho. */
export function normalizeShortcut(value: string): string {
  return value.trim().replace(/^\/+/, "").toLowerCase();
}

/** O "/atalho" sob o cursor: começo do texto ou depois de espaço/quebra. */
export type SlashToken = { start: number; end: number; query: string };

export function slashToken(text: string, caret: number): SlashToken | null {
  if (caret < 1 || caret > text.length) return null;
  let start = caret;
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
  const word = text.slice(start, caret);
  if (!word.startsWith("/")) return null;
  const query = word.slice(1).toLowerCase();
  if (!/^[a-z0-9_-]*$/.test(query)) return null;
  // Até o fim da palavra: com o cursor no meio de "/ob|g", trocar a palavra inteira.
  let end = caret;
  while (end < text.length && !/\s/.test(text[end])) end += 1;
  return { start, end, query };
}

/**
 * As que servem para o que foi digitado: atalho igual primeiro, depois os que
 * começam com ele, depois os que o contêm (no atalho ou no texto).
 */
export function matchQuickReplies(replies: readonly QuickReply[], query: string): QuickReply[] {
  const q = query.toLowerCase();
  if (!q) return [...replies];
  const rank = (reply: QuickReply) => {
    if (reply.shortcut === q) return 0;
    if (reply.shortcut.startsWith(q)) return 1;
    if (reply.shortcut.includes(q)) return 2;
    if (reply.body.toLowerCase().includes(q)) return 3;
    return 4;
  };
  return replies
    .map((reply) => ({ reply, rank: rank(reply) }))
    .filter((entry) => entry.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.reply.shortcut.localeCompare(b.reply.shortcut))
    .map((entry) => entry.reply);
}

/** Sem acento e minúsculo: "Você" e "voce" são a mesma busca. */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Pesquisa da janela "Mensagens rápidas" (2026-12-16, pedido do usuário). Acha
 * pelo atalho OU pelo texto, sem ligar para acento, maiúscula ou a "/" do
 * começo; várias palavras = todas têm que aparecer, em qualquer ordem. Quem bate
 * no atalho vem antes; no empate, a ordem da lista.
 */
export function searchQuickReplies(replies: readonly QuickReply[], search: string): QuickReply[] {
  const words = fold(search).trim().replace(/^\/+/, "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...replies];
  const first: QuickReply[] = [];
  const rest: QuickReply[] = [];
  for (const reply of replies) {
    const shortcut = fold(reply.shortcut);
    const all = `${shortcut} ${fold(reply.body)}`;
    if (!words.every((word) => all.includes(word))) continue;
    (words.every((word) => shortcut.includes(word)) ? first : rest).push(reply);
  }
  return [...first, ...rest];
}

/** Troca o "/atalho" pelo texto; devolve o texto novo e onde fica o cursor. */
export function applyQuickReply(text: string, token: SlashToken, body: string): { text: string; caret: number } {
  const next = text.slice(0, token.start) + body + text.slice(token.end);
  return { text: next, caret: token.start + body.length };
}

/**
 * Quem cadastra, edita e exclui mensagens rápidas (2026-12-07): editor para
 * cima (admin herda). O atendente só consulta. Espelha `@Roles('EDITOR')` do
 * backend, que é quem decide de verdade.
 */
export function canEditQuickReplies(role: SessionRole | null | undefined): boolean {
  return isPanelRole(role) && ROLE_RANK[role] >= ROLE_RANK.EDITOR;
}
