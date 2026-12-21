/**
 * Texto de mensagem do chat com os links clicáveis (2026-12-21, pedido do
 * usuário: link enviado no chat do pedido ou de ajuda tem que abrir).
 *
 * Usado nos três balões: chat do pedido (`OrderChat`), chat de ajuda
 * (`ConversationThread`) e painel da equipe (`ChatsBoard`).
 *
 * Segurança: o texto é de quem escreveu (cliente ou equipe), então só vira
 * link o que começa com `http://`, `https://` ou `www.`, e o endereço passa
 * por `new URL` com protocolo http/https — `javascript:`, `data:` e afins
 * nunca chegam ao `href`. React escapa o resto. Abre em outra aba (o chat
 * continua aberto) com `noopener noreferrer`; `nofollow ugc` porque é
 * conteúdo de usuário.
 */

export type MessagePart = { text: string; href?: string };

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** Pontuação colada no fim que é da frase, não do link ("veja www.x.com."). */
const TRAILING = /[.,;:!?'"»”’]+$/;

function trimEnd(raw: string): string {
  let value = raw.replace(TRAILING, "");
  // Parêntese/colchete de fechamento sem o de abertura é da frase:
  // "(link: https://x.com/a)" → "https://x.com/a".
  for (const [open, close] of [["(", ")"], ["[", "]"]] as const) {
    while (value.endsWith(close) && count(value, close) > count(value, open)) {
      value = value.slice(0, -1).replace(TRAILING, "");
    }
  }
  return value;
}

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

function safeHref(value: string): string | null {
  const candidate = /^www\./i.test(value) ? `https://${value}` : value;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Divide o texto em pedaços; os que são link trazem `href`. */
export function messageParts(text: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const value = trimEnd(match[0]);
    const href = value ? safeHref(value) : null;
    if (!href) continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: value, href });
    last = start + value.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function MessageText({ text }: { text: string }) {
  return (
    <>
      {messageParts(text).map((part, index) =>
        part.href ? (
          <a
            key={index}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="font-medium text-brand-orange underline underline-offset-[3px] [overflow-wrap:anywhere] hover:text-white focus-visible:rounded-[2px] focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
          >
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
