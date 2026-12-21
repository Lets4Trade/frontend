"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { chatImageUrl } from "./api";
import { AttachImageButton, MessageImage, PendingImage, useChatImageDraft } from "./ChatImage";
import { StaffAvatar } from "./StaffAvatar";
import { startsStaffRun, type ChatMessage, type ConversationSummary } from "./types";
import { keepComposerFocus, restoreDraft, useComposerFocus } from "./useComposerFocus";
import { useConversation } from "./useConversation";
import { MessageText } from "./MessageText";

/**
 * Uma conversa dentro do popup de contato.
 *
 * Mesma linguagem dos balões da tela do pedido (Figma 2569:1776) em escala de
 * popup: o do cliente à direita com contorno laranja, o da equipe à esquerda em
 * cinza chapado, e os avisos da loja centrados, sem balão.
 *
 * Resposta da equipe leva o rosto e o primeiro nome de quem respondeu
 * (2026-10-23), também quando veio pelo Discord — só no começo de cada
 * sequência do mesmo atendente.
 */
export function ConversationThread({
  conversation,
  onBack,
  onActivity,
}: {
  conversation: ConversationSummary;
  onBack: () => void;
  /** Avisa o popup que houve mensagem nova (para a lista ficar em dia). */
  onActivity?: () => void;
}) {
  const { messages, loading, error, status, send, sendImage, close, closed } = useConversation(conversation.id, {
    initialStatus: conversation.status,
  });
  const [draft, setDraft] = useState("");
  // Imagem anexada ou colada (Ctrl+V), 2026-12-01 — ver `ChatImage.tsx`.
  const image = useChatImageDraft();
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusComposer = useComposerFocus(inputRef, image.file ?? closing);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if ((!text && !image.file) || sending) return;
    const file = image.file;
    setSending(true);
    focusComposer();
    // Texto sai da caixa na hora, para já escrever a próxima; falhou, volta.
    // Com imagem, a prévia e a legenda ficam até o envio terminar.
    if (!file) setDraft("");
    const ok = file ? await sendImage(file, text) : await send(text);
    setSending(false);
    if (!ok) {
      if (!file) setDraft((current) => restoreDraft(text, current));
      return;
    }
    if (file) {
      setDraft("");
      image.clear();
    }
    onActivity?.();
  }

  // Encerrar não pede confirmação: é desfeito escrevendo de novo.
  async function handleClose() {
    if (closing) return;
    setClosing(true);
    if (await close()) onActivity?.();
    setClosing(false);
  }

  let lastDay = "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-[10px] border-b border-brand-hairline px-[16px] py-[12px]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar para as conversas"
          className="flex size-[32px] shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
        >
          <Image src="/icons/order/arrow.svg" alt="" width={14} height={14} aria-hidden className="size-[14px] rotate-90" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-poppins text-[14px] font-semibold text-white">{conversation.subject}</p>
          <p className="truncate font-helvetica text-[12px] text-brand-fg-subtle">
            {conversation.orderReference ? `Pedido ${conversation.orderReference} · ` : ""}
            {closed ? "Encerrada. Escreva para reabrir" : "Equipe Lets4Trade"}
          </p>
        </div>
        {!closed ? (
          <button
            type="button"
            onClick={handleClose}
            disabled={closing}
            className="h-[30px] shrink-0 rounded-full border border-white/20 px-[12px] font-poppins text-[12px] font-semibold text-white/85 transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none disabled:opacity-60"
          >
            Encerrar
          </button>
        ) : null}
      </div>

      <div
        ref={listRef}
        className="scrollbar-orange min-h-0 flex-1 overflow-y-auto px-[16px] py-[12px]"
        aria-live="polite"
        aria-busy={loading}
      >
        {loading && messages.length === 0 ? (
          <p className="pt-[40px] text-center font-helvetica text-[13px] text-brand-fg-subtle">Carregando…</p>
        ) : (
          messages.map((message, index) => {
            const showDay = message.day !== lastDay;
            lastDay = message.day;
            return (
              <div key={message.id}>
                {showDay ? (
                  <p className="mx-auto my-[10px] w-fit rounded-[10px] border border-white/15 px-[12px] py-[3px] font-poppins text-[11px] text-white/80">
                    {message.day}
                  </p>
                ) : null}
                <ThreadBubble
                  message={message}
                  showAuthor={startsStaffRun(message, messages[index - 1])}
                  imageSrc={message.image ? chatImageUrl(conversation.id, message.id) : null}
                />
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={handleSend} className="border-t border-brand-hairline px-[16px] py-[12px]">
        <div className={image.previewUrl || image.error ? "mb-[10px]" : ""}>
          <PendingImage url={image.previewUrl} error={image.error} onRemove={image.clear} />
        </div>
        <div className="flex items-center gap-[8px]">
          <AttachImageButton onPick={image.pick} disabled={sending} className="size-[34px]" />
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onPaste={sending ? undefined : image.onPaste}
            maxLength={2000}
            // `readOnly`, nunca `disabled`: desativar tira o cursor da caixa.
            readOnly={sending && image.file !== null}
            aria-label="Escrever mensagem"
            placeholder={image.file ? "Legenda (opcional)" : "Escrever mensagem"}
            className="h-[42px] min-w-0 flex-1 rounded-full border border-brand-border bg-[image:var(--brand-surface-fill)] px-[18px] font-poppins text-[14px] text-white outline-none placeholder:text-white/50 focus-visible:border-brand-orange read-only:opacity-60"
          />
          <button
            type="submit"
            onMouseDown={keepComposerFocus}
            aria-label="Enviar mensagem"
            disabled={sending || (draft.trim() === "" && !image.file)}
            className="size-[42px] shrink-0 rounded-full transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Image src="/icons/order/send-button.svg" alt="" width={42} height={42} aria-hidden className="size-[42px]" />
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-[8px] font-helvetica text-[12px] text-red-9">{error}</p>
        ) : status !== "online" ? (
          <p role="status" className="mt-[8px] font-helvetica text-[12px] text-brand-fg-subtle">
            {status === "conectando" ? "Conectando…" : ""}
          </p>
        ) : null}
      </form>
    </div>
  );
}

function ThreadBubble({
  message,
  showAuthor,
  imageSrc,
}: {
  message: ChatMessage;
  showAuthor: boolean;
  imageSrc: string | null;
}) {
  if (message.from === "sistema") {
    return (
      <p className="my-[8px] text-center font-helvetica text-[12px] leading-[16px] text-brand-fg-subtle">
        {message.body}
      </p>
    );
  }

  const mine = message.from === "cliente";
  return (
    <div className={`mb-[8px] flex items-start gap-[10px] ${mine ? "justify-end" : "justify-start"}`}>
      {!mine ? (
        // Sequência do mesmo atendente: o espaço do rosto fica, para os balões
        // continuarem alinhados um embaixo do outro.
        showAuthor ? (
          <span className="mt-[2px]">
            <StaffAvatar name={message.authorName} avatarUrl={message.authorAvatarUrl} size={28} />
          </span>
        ) : (
          <span aria-hidden className="w-[28px] shrink-0" />
        )
      ) : null}
      <div
        title={message.at}
        className={`max-w-[80%] rounded-[12px] px-[12px] py-[8px] ${mine ? "border border-brand-orange bg-[image:var(--brand-surface-fill)]" : "bg-[#1b1b1b]"
          }`}
      >
        {!mine && showAuthor ? (
          <p className="mb-[2px] font-poppins text-[11px] font-semibold text-brand-orange">
            {message.authorName || "Suporte"}
          </p>
        ) : null}
        {imageSrc ? <MessageImage src={imageSrc} /> : null}
        {message.body ? (
          <p
            className={`font-poppins text-[14px] leading-[20px] break-words whitespace-pre-wrap text-white ${imageSrc ? "mt-[6px]" : ""}`}
          >
            <MessageText text={message.body} />
          </p>
        ) : null}
        <p className="mt-[2px] text-right font-helvetica text-[10px] text-white/50">{message.at}</p>
      </div>
    </div>
  );
}
