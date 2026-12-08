"use client";

import { Image as ImageIcon } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { applyQuickReply, matchQuickReplies, slashToken, type QuickReply } from "./quickReplies";

/**
 * O "/" do campo de resposta (2026-12-07): enquanto o atendente digita um
 * "/atalho", a lista das mensagens rápidas abre acima do campo. ↑/↓ escolhem,
 * Enter ou Tab trocam o atalho pelo texto (não enviam), Esc fecha.
 *
 * `onPicked` (2026-12-07): avisa quem usa o campo da mensagem escolhida — a
 * tela de chats põe a IMAGEM dela como anexo pendente.
 */
export function useQuickReplyPicker(
  replies: readonly QuickReply[],
  draft: string,
  setDraft: (next: string) => void,
  onPicked?: (reply: QuickReply) => void,
) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  // Esc fecha a lista DESTE atalho; outro "/" abre de novo.
  const [dismissed, setDismissed] = useState<number | null>(null);

  const token = replies.length > 0 ? slashToken(draft, caret) : null;
  const matches = token ? matchQuickReplies(replies, token.query) : [];
  const open = token !== null && matches.length > 0 && dismissed !== token.start;
  const active = Math.min(highlight, Math.max(matches.length - 1, 0));

  function track(element: HTMLTextAreaElement) {
    setCaret(element.selectionStart ?? element.value.length);
  }

  function pick(reply: QuickReply) {
    if (!token) return;
    const next = applyQuickReply(draft, token, reply.body);
    setDraft(next.text);
    setCaret(next.caret);
    setHighlight(0);
    onPicked?.(reply);
    requestAnimationFrame(() => {
      const element = inputRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(next.caret, next.caret);
    });
  }

  /** `true` quando a tecla foi da lista (quem chamou não envia nem quebra linha). */
  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!open) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight((active + step + matches.length) % matches.length);
      return true;
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      pick(matches[active]);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setDismissed(token?.start ?? null);
      return true;
    }
    return false;
  }

  const inputProps = {
    ref: inputRef,
    role: "combobox" as const,
    "aria-autocomplete": "list" as const,
    "aria-expanded": open,
    "aria-controls": open ? listId : undefined,
    "aria-activedescendant": open ? `${listId}-${active}` : undefined,
    onSelect: (event: { currentTarget: HTMLTextAreaElement }) => track(event.currentTarget),
    onClick: (event: { currentTarget: HTMLTextAreaElement }) => track(event.currentTarget),
  };

  function onTyped(element: HTMLTextAreaElement) {
    track(element);
    setHighlight(0);
    setDismissed(null);
  }

  const menu = open ? (
    <ul
      id={listId}
      role="listbox"
      aria-label="Mensagens rápidas"
      className="scrollbar-orange absolute right-0 bottom-full left-0 z-20 mb-[8px] max-h-[260px] overflow-y-auto rounded-[16px] border border-brand-border bg-brand-surface p-[6px] shadow-[0_12px_30px_rgba(0,0,0,0.55)]"
    >
      {matches.map((reply, index) => (
        <li
          key={reply.id}
          id={`${listId}-${index}`}
          role="option"
          aria-selected={index === active}
          // `mousedown` e não `click`: o campo não perde o foco (nem o cursor).
          onMouseDown={(event) => {
            event.preventDefault();
            pick(reply);
          }}
          onMouseEnter={() => setHighlight(index)}
          className={cn(
            "flex cursor-pointer items-baseline gap-[10px] rounded-[10px] px-[12px] py-[8px]",
            index === active ? "bg-white/10" : "hover:bg-white/5",
          )}
        >
          <span className="shrink-0 font-poppins text-[13px] font-bold text-brand-orange">/{reply.shortcut}</span>
          <span className="min-w-0 flex-1 truncate font-poppins text-[13px] text-white/80">{reply.body}</span>
          {reply.image ? (
            <span className="flex shrink-0 items-center gap-[4px] font-poppins text-[11px] text-white/60">
              <ImageIcon aria-hidden className="size-[13px]" />
              imagem
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  ) : null;

  return { inputProps, handleKey, onTyped, menu };
}
