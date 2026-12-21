"use client";

import Image from "next/image";
import { skipOptimizer } from "@/lib/imageOptimizer";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { chatImageUrl, createConversation, sendImageHttp } from "@/features/support/api";
import { CHAT_IMAGE_TYPES, MessageImage, PendingImage, useChatImageDraft } from "@/features/support/ChatImage";
import type { SocketStatus } from "@/features/support/socket";
import { OrderNotifyInvite } from "@/features/support/ReplyAlerts";
import { StaffAvatar } from "@/features/support/StaffAvatar";
import { startsStaffRun, type ChatMessage, type ConversationStatus } from "@/features/support/types";
import { keepComposerFocus, restoreDraft, useComposerFocus } from "@/features/support/useComposerFocus";
import { useConversation } from "@/features/support/useConversation";
import { MessageText } from "@/features/support/MessageText";

/**
 * Chat do pedido (Figma 2569:1776) — painel de 555×696.
 *
 * Desde 2026-09-15 é uma CONVERSA DE ATENDIMENTO ligada ao pedido — a mesma que
 * aparece no popup de contato, no painel `/admin/chats` e no Discord. Os dados
 * vêm de `features/support`; este arquivo cuida só do desenho do arquivo.
 *
 * O histórico chega pronto do servidor; o socket (`/ws/support`) entrega o que
 * acontece dali em diante. Pedido pago já chega com a conversa aberta pelo back
 * (2026-10-20); pedido sem conversa ainda (pendente, ou pago antes disso): a
 * PRIMEIRA mensagem abre uma, com o assunto "Pedido <referência>".
 *
 * Os dois botões do rodapé são ASSETS INTEIROS (2571:1806 e 2571:1814): o SVG
 * exportado já traz o círculo, o preenchimento e o glifo.
 */
export function OrderChat({
  reference,
  subject,
  initialConversationId,
  initialMessages,
  initialStatus,
  userAvatar,
  justPaid = false,
}: {
  reference: string;
  /**
   * Chegou aqui logo depois de pagar (2026-10-16): aviso de pagamento aprovado
   * no topo e uma primeira mensagem já escrita — o caminho mais curto até a
   * equipe é um "Enviar". Desde 2026-10-20 a conversa já existe (o back a abre
   * na venda confirmada, com uma linha do sistema), e a equipe pode escrever
   * primeiro.
   */
  justPaid?: boolean;
  /** Assunto da conversa aberta aqui. Padrão: "Pedido <referência>". */
  subject?: string;
  initialConversationId: string | null;
  initialMessages: ChatMessage[];
  /** Situação da conversa ao carregar a página — o cliente também encerra. */
  initialStatus?: ConversationStatus;
  userAvatar?: string;
}) {
  const [conversationId, setConversationId] = useState(initialConversationId);
  const { messages, status, send, sendImage, append, close, closed, error } = useConversation(conversationId, {
    initialMessages,
    initialStatus,
    // O histórico já veio do servidor; e a conversa criada aqui nasce com a
    // mensagem que acabou de ser enviada.
    loadHistory: false,
  });
  const [draft, setDraft] = useState(() =>
    // A linha do sistema da conversa aberta na venda não conta: o que importa
    // é o cliente ainda não ter escrito.
    justPaid && !initialMessages.some((message) => message.from === "cliente")
      ? `Olá! Acabei de pagar o pedido ${reference}.`
      : "",
  );
  const inputRef = useRef<HTMLInputElement>(null);
  // Imagem anexada (botão da galeria) ou colada com Ctrl+V — 2026-12-01.
  const image = useChatImageDraft();
  const fileRef = useRef<HTMLInputElement>(null);

  // Recém-pago: o cursor já no campo, pronto para enviar. O `?pago=1` sai do
  // endereço (sem navegar), para recarregar a página não repetir o aviso.
  useEffect(() => {
    if (!justPaid) return;
    inputRef.current?.focus();
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [justPaid]);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const focusComposer = useComposerFocus(inputRef, image.file ?? closing);

  // Encerrar não pede confirmação: escrever de novo reabre.
  async function handleClose() {
    if (closing) return;
    setClosing(true);
    await close();
    setClosing(false);
  }

  const listRef = useRef<HTMLDivElement>(null);

  // Toda mensagem nova rola a lista para o fim — numa conversa, o que importa é
  // sempre a última linha.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if ((text === "" && !image.file) || sending) return;

    const file = image.file;
    setSending(true);
    setCreateError(null);
    focusComposer();
    // Texto sai da caixa na hora, para já escrever a próxima; falhou, volta.
    // Com imagem, a prévia e a legenda ficam até o envio terminar.
    if (!file) setDraft("");
    const restore = () => {
      if (!file) setDraft((current) => restoreDraft(text, current));
    };
    // A conversa abriu: daqui em diante o texto já chegou à equipe.
    let delivered = false;
    try {
      if (!conversationId) {
        // Sem conversa ainda: a primeira mensagem a abre. Só com imagem, a
        // abertura leva uma linha curta e a imagem vem logo em seguida.
        const created = await createConversation({
          subject: subject ?? `Pedido ${reference}`,
          body: text || "Enviei uma imagem.",
          orderReference: reference,
        });
        setConversationId(created.conversation.id);
        append(created.message);
        delivered = true;
        if (file) append(await sendImageHttp(created.conversation.id, file));
      } else if (!(file ? await sendImage(file, text) : await send(text))) {
        restore();
        return;
      }
      if (file) {
        setDraft("");
        image.clear();
      }
    } catch (cause) {
      if (!delivered) restore();
      setCreateError(cause instanceof Error ? cause.message : "Mensagem não enviada.");
    } finally {
      setSending(false);
    }
  }

  const noteStatus: SocketStatus | "sem-conversa" | "encerrada" = !conversationId
    ? "sem-conversa"
    : closed
      ? "encerrada"
      : status;
  // O rótulo de data só aparece quando o dia MUDA — é como o arquivo mostra:
  // uma pílula acima do primeiro recado de cada dia.
  let lastDay = "";

  return (
    // `#chat`: o número do pedido (lista, resumo, pagamento) leva direto aqui —
    // na caixa de fora, para o convite de avisos entrar na tela junto.
    <div id="chat" className="relative w-full max-w-[555px] scroll-mt-[110px] lg:scroll-mt-[180px]">
    {/* EM CIMA do chat (2026-12-16, pedido do usuário). No desktop ocupa os
        192px livres acima, sem empurrar o chat do lugar do desenho. */}
    <OrderNotifyInvite className="mb-[12px] lg:absolute lg:inset-x-0 lg:bottom-full" />
    <section
      aria-label="Conversa sobre o pedido"
      className="flex h-[560px] w-full flex-col rounded-[30px] border border-white/20 bg-[#070707] p-[16px] lg:h-[696px] lg:p-[25px]"
    >
      {justPaid ? (
        <div
          role="status"
          className="mb-[16px] shrink-0 rounded-[18px] border border-[#22c55e]/35 bg-[#22c55e]/10 px-[18px] py-[14px]"
        >
          <p className="font-poppins text-[16px] font-bold text-[#4ade80]">Pagamento aprovado!</p>
          <p className="mt-[4px] font-helvetica text-[14px] leading-[20px] text-white/85">
            Seu pedido {reference} já está com a equipe. Fale com o atendente por aqui para combinar a entrega.
          </p>
        </div>
      ) : null}

      {conversationId && !closed ? (
        <div className="mb-[12px] flex shrink-0 justify-end">
          <button
            type="button"
            onClick={handleClose}
            disabled={closing}
            className="h-[34px] rounded-full border border-white/20 px-[16px] font-poppins text-[13px] font-semibold text-white/85 transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none disabled:opacity-60"
          >
            Encerrar conversa
          </button>
        </div>
      ) : null}

      <div ref={listRef} className="scrollbar-orange min-h-0 flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <p className="pt-[60px] text-center font-poppins text-[16px] text-brand-fg-muted">
            Ainda não há mensagens neste pedido.
          </p>
        ) : (
          messages.map((message, index) => {
            const showDay = message.day !== lastDay;
            lastDay = message.day;
            return (
              <div key={message.id}>
                {showDay ? <DayPill label={message.day} /> : null}
                <Bubble
                  message={message}
                  userAvatar={userAvatar}
                  showAuthor={startsStaffRun(message, messages[index - 1])}
                  imageSrc={message.image && conversationId ? chatImageUrl(conversationId, message.id) : null}
                />
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={handleSend} className="mt-[25px] shrink-0">
        {image.previewUrl || image.error ? (
          <div className="mb-[12px]">
            <PendingImage url={image.previewUrl} error={image.error} onRemove={image.clear} />
          </div>
        ) : null}
        <div className="flex items-center gap-[15px]">
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onPaste={sending ? undefined : image.onPaste}
            // `readOnly`, nunca `disabled`: desativar tira o cursor da caixa.
            readOnly={sending && image.file !== null}
            maxLength={2000}
            aria-label="Escrever mensagem"
            placeholder={image.file ? "Legenda (opcional)" : "Escrever mensagem"}
            className="h-[50px] min-w-0 flex-1 rounded-full border border-brand-border lg:w-[375px] lg:flex-none bg-[image:var(--brand-surface-fill)] px-[25px] font-poppins text-[16px] tracking-[0.16px] text-white outline-none placeholder:text-white/60 focus-visible:border-brand-orange read-only:opacity-60"
          />
          <ComposerButton
            type="submit"
            label="Enviar mensagem"
            icon="/icons/order/send-button.svg"
            disabled={sending || (draft.trim() === "" && !image.file)}
          />
          {/* Anexar imagem (2026-12-01): o botão da galeria do arquivo abre o
              seletor; Ctrl+V no campo também anexa. */}
          <ComposerButton
            type="button"
            label="Anexar imagem"
            icon="/icons/order/gallery-button.svg"
            disabled={sending}
            onClick={() => fileRef.current?.click()}
          />
          <input
            ref={fileRef}
            type="file"
            accept={CHAT_IMAGE_TYPES.join(",")}
            hidden
            onChange={(event) => {
              image.pick(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </div>

        {createError || error ? (
          <p role="alert" className="mt-[12px] font-helvetica text-[13px] leading-[18px] text-red-9">
            {createError ?? error}
          </p>
        ) : (
          <ConnectionNote status={noteStatus} />
        )}
      </form>
    </section>
    </div>
  );
}

/**
 * Estado da conexão, logo abaixo do campo.
 *
 * Só aparece quando NÃO está online: com a conversa funcionando, dizer "online"
 * é ruído. Sem socket o envio continua funcionando pelo HTTP — o aviso diz só
 * que as respostas não chegam sozinhas.
 */
function ConnectionNote({ status }: { status: SocketStatus | "sem-conversa" | "encerrada" }) {
  if (status === "online") return null;

  return (
    <p
      role="status"
      className="mt-[12px] font-helvetica text-[13px] leading-[18px] text-brand-fg-subtle"
    >
      {status === "sem-conversa"
        ? "Escreva para falar com a equipe sobre este pedido."
        : status === "encerrada"
          ? "Conversa encerrada. Escreva para reabrir."
          : status === "conectando"
            ? "Conectando à conversa…"
            : "Sem conexão em tempo real. Você ainda pode enviar; recarregue para ver respostas novas."}
    </p>
  );
}

/** Pílula de data: 117×34, raio 12, contorno branco a 15%. */
function DayPill({ label }: { label: string }) {
  return (
    // `w-fit` junto do `mx-auto`: sem ele o `flex` num bloco estica para a
    // largura toda do painel, e a pílula de 117px do arquivo vira uma faixa.
    <p className="mx-auto mt-0 mb-[27px] flex h-[34px] w-fit min-w-[117px] items-center justify-center rounded-[12px] border border-white/15 px-[20px] font-poppins text-[13px] tracking-[0.13px] text-white">
      {label}
    </p>
  );
}

/**
 * Balão de 56px de altura, raio 12, com a sombra funda do arquivo.
 *
 * O do CLIENTE vai à direita, com contorno laranja sobre o vidro e o avatar
 * DEPOIS do texto; o do suporte vai à esquerda, cinza chapado (#1b1b1b) e com o
 * avatar antes. É o que dispensa qualquer legenda de "quem falou".
 *
 * O avatar do suporte é o rosto de QUEM respondeu (2026-10-23), com o primeiro
 * nome acima do texto no começo de cada sequência do mesmo atendente.
 */
function Bubble({
  message,
  userAvatar,
  showAuthor,
  imageSrc,
}: {
  message: ChatMessage;
  userAvatar?: string;
  showAuthor: boolean;
  imageSrc: string | null;
}) {
  // Aviso da própria loja ("Conversa encerrada pela equipe"): linha centrada,
  // sem avatar — não é ninguém falando.
  if (message.from === "sistema") {
    return (
      <p className="mb-[15px] text-center font-helvetica text-[13px] leading-[18px] text-brand-fg-subtle">
        {message.body}
      </p>
    );
  }

  const mine = message.from === "cliente";

  return (
    <div className={`mb-[15px] flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        title={message.at}
        className={`flex min-h-[56px] max-w-full items-center gap-[10px] rounded-[12px] px-[10px] py-[7px] shadow-[0px_17px_10.1px_0px_rgba(0,0,0,0.3)] ${
          mine
            ? "flex-row-reverse border border-brand-orange bg-[image:var(--brand-surface-fill)]"
            : "bg-[#1b1b1b]"
        }`}
      >
        {mine ? (
          <Image
            src={userAvatar || "/images/avatar-placeholder.png"}
            unoptimized={skipOptimizer(userAvatar)}
            alt=""
            width={42}
            height={42}
            aria-hidden
            className="size-[42px] shrink-0 rounded-full object-cover"
          />
        ) : (
          <StaffAvatar name={message.authorName} avatarUrl={message.authorAvatarUrl} size={42} />
        )}
        <div className="min-w-0">
          {!mine && showAuthor ? (
            <p className="font-poppins text-[12px] leading-[16px] font-semibold text-brand-orange">
              {message.authorName || "Suporte"}
            </p>
          ) : null}
          {imageSrc ? (
            <div className="py-[4px]">
              <MessageImage src={imageSrc} />
            </div>
          ) : null}
          {message.body ? (
            <p className="font-poppins text-[16px] leading-[24px] break-words text-white">
              <MessageText text={message.body} />
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ComposerButton({
  type,
  label,
  icon,
  disabled,
  onClick,
}: {
  type: "submit" | "button";
  label: string;
  icon: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      onMouseDown={type === "submit" ? keepComposerFocus : undefined}
      title={onClick ? `${label} (ou cole com Ctrl+V)` : undefined}
      aria-label={label}
      className="size-[50px] shrink-0 rounded-full transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Image src={icon} alt="" width={50} height={50} aria-hidden className="size-[50px]" />
    </button>
  );
}
