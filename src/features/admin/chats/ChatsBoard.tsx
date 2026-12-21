"use client";

import Link from "next/link";
import { USER_LINK_CLASS, adminUserHref } from "@/features/admin/users/href";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toastError, toastOk } from "@/components/ui/Toasts";
import { InlineSelect } from "@/features/admin/orders/InlineSelect";
import { attendantName, type Attendant } from "@/features/admin/orders/types";
import { safeAvatarPath } from "@/features/support/presenceTypes";
import { useSupportSocket } from "@/features/support/socket";
import { StaffAvatar } from "@/features/support/StaffAvatar";
import { listTime } from "@/features/support/types";
import { cn } from "@/lib/cn";
import { AttachImageButton, MessageImage, PendingImage, useChatImageDraft } from "@/features/support/ChatImage";
import { keepComposerFocus, restoreDraft, useComposerFocus } from "@/features/support/useComposerFocus";
import { fetchQuickReplyImage, replyAsStaff, sendStaffImage, staffChatImageUrl, updateConversation } from "./api";
import { ChatOrderSummary, type ChatOrderControls } from "./ChatOrderSummary";
import { refreshChatUnread } from "./chatUnread";
import { CustomerNotesPanel } from "./CustomerNotesPanel";
import type { QuickReply } from "./quickReplies";
import { useQuickReplyPicker } from "./QuickReplyMenu";
import type { ChatOrder, StaffConversation, StaffConversationDetail, StaffMessage } from "./types";
import { MessageText } from "@/features/support/MessageText";

const UNASSIGNED = "sem-atendente";

/**
 * Quadro de atendimento (`/admin/chats`) — fora do Figma, no idioma do painel.
 *
 * O SERVIDOR entrega a página filtrada e a conversa escolhida (tudo na URL, como
 * no resto do painel). Daqui em diante o socket da equipe mantém a tela viva:
 * uma conversa que recebe mensagem sobe para o topo e acende, e a conversa
 * aberta recebe as mensagens sem recarregar — inclusive as que a equipe
 * responder pelo Discord.
 *
 * Trocar de conversa é NAVEGAR (`?conversa=`): o endereço fica compartilhável
 * entre atendentes e o botão voltar funciona.
 */
export function ChatsBoard({
  items: initialItems,
  detail,
  order = null,
  attendants,
  hrefFor,
  listHref = "/admin/chats",
  currentStaffId,
  canOpenUsers = false,
  orderControls,
  quickReplies = [],
}: {
  /** Mensagens rápidas do campo de resposta ("/obg", 2026-12-07). */
  quickReplies?: QuickReply[];
  /** A lista com os mesmos filtros e SEM conversa aberta — o "← Conversas" do celular. */
  listHref?: string;
  /** Situação + comprovantes de entrega no quadro do pedido (2026-10-28). */
  orderControls: ChatOrderControls;
  /** Nome do cliente vira link para a ficha em Usuários (só ADMIN, 2026-10-23). */
  canOpenUsers?: boolean;
  items: StaffConversation[];
  detail: StaffConversationDetail | null;
  /** O pedido da conversa aberta (2026-10-20), já montado no servidor. */
  order?: ChatOrder | null;
  attendants: Attendant[];
  /** Endereços já montados no servidor, por conversa. */
  hrefFor: Record<string, string>;
  currentStaffId: string | null;
}) {
  const [items, setItems] = useState<StaffConversation[]>(initialItems);
  const [conversation, setConversation] = useState(detail?.conversation ?? null);
  const [messages, setMessages] = useState<StaffMessage[]>(detail?.messages ?? []);
  const { socket, status } = useSupportSocket(true);
  const router = useRouter();

  // A página nova do servidor substitui o estado local. A lista e a conversa são
  // lidas EM PARALELO, então a linha da conversa aberta ainda chega "não lida"
  // — abrir é o que a marca como lida.
  useEffect(() => {
    const openedId = detail?.conversation.id;
    setItems(openedId ? initialItems.map((item) => (item.id === openedId ? { ...item, unread: false } : item)) : initialItems);
  }, [initialItems, detail]);
  useEffect(() => {
    setConversation(detail?.conversation ?? null);
    setMessages(detail?.messages ?? []);
    // Abrir a conversa (a leitura do servidor) a marcou como lida: o ponto de
    // "Chats" no menu relê.
    if (detail) refreshChatUnread();
  }, [detail]);

  const openId = conversation?.id ?? null;
  const openIdRef = useRef(openId);
  openIdRef.current = openId;

  useEffect(() => {
    if (!socket) return;

    const upsert = (summary: StaffConversation) => {
      setItems((current) => {
        const exists = current.some((item) => item.id === summary.id);
        // Conversa que não está nesta página/filtro só entra se for movimento
        // novo — sobe para o topo, que é onde a equipe olha.
        return exists || summary.status === "ABERTA"
          ? [summary, ...current.filter((item) => item.id !== summary.id)]
          : current;
      });
      if (summary.id === openIdRef.current) setConversation(summary);
    };

    const onMessage = ({ conversation: summary, message }: { conversation: StaffConversation; message: StaffMessage }) => {
      const isOpen = summary.id === openIdRef.current;
      upsert(isOpen ? { ...summary, unread: false } : summary);
      if (isOpen) {
        setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
        // Com a confirmação do backend, o ponto de "Chats" no menu relê.
        if (message.author === "CLIENTE") socket.emit("lida", { conversationId: summary.id }, () => refreshChatUnread());
      }
    };

    // Reconexão (2026-12-13): mensagens e conversas novas que chegaram com o
    // socket caído não vêm pelo socket. Relê a lista e a conversa aberta do
    // servidor (a página nova substitui o estado local, efeitos acima).
    let connectedOnce = socket.connected;
    const onConnect = () => {
      if (connectedOnce) router.refresh();
      connectedOnce = true;
    };

    socket.on("equipe:mensagem", onMessage);
    socket.on("equipe:conversa", upsert);
    socket.on("connect", onConnect);
    return () => {
      socket.off("equipe:mensagem", onMessage);
      socket.off("equipe:conversa", upsert);
      socket.off("connect", onConnect);
    };
  }, [socket, router]);

  return (
    // CELULAR (2026-11-02): como app de mensagens — abaixo de `lg` aparece a
    // LISTA ou a CONVERSA, nunca as duas empilhadas (a conversa ficava lá
    // embaixo, depois de toda a lista). Com conversa aberta, a moldura ocupa a
    // altura da tela e a conversa tem "← Conversas" para voltar.
    <div
      className={cn(
        "grid grid-cols-1 overflow-hidden rounded-[20px] border border-brand-border bg-[image:var(--brand-surface-fill)] lg:h-[calc(var(--dvh)-260px)] lg:min-h-[640px] lg:grid-cols-[minmax(300px,420px)_1fr] lg:rounded-[30px]",
        conversation ? "h-[calc(var(--dvh)-90px)] min-h-[480px]" : "min-h-[320px]",
      )}
    >
      <aside
        className={cn(
          "min-h-0 flex-col border-b border-brand-hairline lg:flex lg:border-r lg:border-b-0",
          conversation ? "hidden" : "flex",
        )}
        aria-label="Conversas"
      >
        <div className="scrollbar-orange min-h-0 flex-1 overflow-y-auto">
          {items.length === 0 ? (
            <p className="px-[30px] pt-[40px] font-poppins text-[15px] text-brand-fg-muted">
              Nenhuma conversa com esses filtros.
            </p>
          ) : (
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <Link
                    href={hrefFor[item.id] ?? `/admin/chats?conversa=${item.id}`}
                    scroll={false}
                    aria-current={item.id === openId ? "true" : undefined}
                    className={cn(
                      // Não lida (2026-11-23, "não tem indicador de mensagem
                      // nova"): barra laranja na borda, fundo aceso e "NOVA" —
                      // o ponto de 9px sozinho passava despercebido.
                      "flex gap-[12px] border-b border-l-[3px] border-b-brand-hairline px-[16px] py-[14px] transition-colors hover:bg-white/5 lg:px-[25px] lg:py-[16px]",
                      item.unread ? "border-l-brand-orange bg-brand-orange/[0.08]" : "border-l-transparent",
                      item.id === openId && "bg-white/[0.07]",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-[6px] size-[10px] shrink-0 rounded-full",
                        item.unread ? "bg-brand-orange shadow-[0_0_8px_rgba(255,115,0,0.85)]" : "bg-transparent",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-[10px]">
                        <span className={cn("truncate font-poppins text-[15px] text-white", item.unread ? "font-bold" : "font-medium")}>
                          {item.customer.name || item.customer.username || "Cliente"}
                        </span>
                        <span className="flex shrink-0 items-center gap-[6px]">
                          {item.unread ? (
                            <span className="rounded-full bg-brand-orange px-[7px] py-[1px] font-poppins text-[10px] font-bold tracking-[0.04em] text-black">
                              NOVA
                            </span>
                          ) : null}
                          <span
                            className={cn(
                              "font-helvetica text-[12px]",
                              item.unread ? "font-bold text-brand-orange" : "text-brand-fg-subtle",
                            )}
                          >
                            {listTime(item.lastMessageAt)}
                          </span>
                        </span>
                      </span>
                      <span className="block truncate font-poppins text-[13px] text-white/80">{item.subject}</span>
                      <span
                        className={cn(
                          "mt-[2px] block truncate font-helvetica text-[13px]",
                          item.unread ? "font-bold text-white" : "text-brand-placeholder",
                        )}
                      >
                        {item.lastAuthor === "SUPORTE" ? "Você: " : ""}
                        {item.lastPreview || " "}
                      </span>
                      <span className="mt-[6px] flex flex-wrap gap-[6px]">
                        {item.orderReference ? <Tag>Pedido {item.orderReference}</Tag> : null}
                        {item.status === "FECHADA" ? <Tag muted>Encerrada</Tag> : null}
                        <Tag muted>{item.assignee?.name ?? "Sem atendente"}</Tag>
                        {item.unread ? <span className="sr-only">Mensagem nova do cliente</span> : null}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="border-t border-brand-hairline px-[25px] py-[10px] font-helvetica text-[12px] text-brand-fg-subtle" role="status">
          {status === "online" ? "Atualizando em tempo real" : status === "conectando" ? "Conectando…" : ""}
        </p>
      </aside>

      {conversation ? (
        <ConversationPane
          key={conversation.id}
          conversation={conversation}
          contact={detail?.contact ?? {}}
          notes={detail?.conversation.id === conversation.id ? detail?.notes : undefined}
          // Só o pedido DESTA conversa: o estado local pode estar à frente da página.
          order={order && order.purchase.reference === conversation.orderReference ? order : null}
          messages={messages}
          attendants={attendants}
          currentStaffId={currentStaffId}
          canOpenUsers={canOpenUsers}
          orderControls={orderControls}
          quickReplies={quickReplies}
          backHref={listHref}
          onSent={(summary, message) => {
            setConversation(summary);
            setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
          }}
          onUpdated={setConversation}
        />
      ) : (
        <div className="hidden items-center justify-center p-[40px] lg:flex">
          <p className="font-poppins text-[16px] text-brand-fg-muted">Escolha uma conversa na lista.</p>
        </div>
      )}
    </div>
  );
}

function ConversationPane({
  conversation,
  contact,
  notes,
  order,
  messages,
  attendants,
  currentStaffId,
  canOpenUsers,
  orderControls,
  quickReplies,
  backHref,
  onSent,
  onUpdated,
}: {
  quickReplies: QuickReply[];
  backHref: string;
  canOpenUsers: boolean;
  orderControls: ChatOrderControls;
  conversation: StaffConversation;
  contact: StaffConversationDetail["contact"];
  notes?: StaffConversationDetail["notes"];
  order: ChatOrder | null;
  messages: StaffMessage[];
  attendants: Attendant[];
  currentStaffId: string | null;
  onSent: (conversation: StaffConversation, message: StaffMessage) => void;
  onUpdated: (conversation: StaffConversation) => void;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  // Imagem anexada ou colada com Ctrl+V (2026-12-01).
  const image = useChatImageDraft();
  // "/obg" → texto pronto (2026-12-07): a lista abre acima do campo. Mensagem
  // COM imagem: a imagem entra como anexo pendente (dá para tirar no "×").
  const quick = useQuickReplyPicker(quickReplies, draft, setDraft, (reply) => {
    if (!reply.image) return;
    fetchQuickReplyImage(reply)
      .then((file) => image.pick(file))
      .catch((problem: unknown) =>
        image.setError(problem instanceof Error ? problem.message : "Não deu para carregar a imagem."),
      );
  });
  // `busy` no gatilho: "Assumir", "Encerrar" e o atendente desativam o próprio
  // botão, e o cursor volta para a caixa quando a ação termina.
  const focusComposer = useComposerFocus(quick.inputProps.ref, image.file ?? busy);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if ((!text && !image.file) || busy) return;
    const file = image.file;
    setBusy(true);
    focusComposer();
    // Texto sai da caixa na hora, para já escrever a próxima; falhou, volta.
    // Com imagem, a prévia e a legenda ficam até o envio terminar.
    if (!file) setDraft("");
    try {
      const result = file
        ? await sendStaffImage(conversation.id, file, text)
        : await replyAsStaff(conversation.id, text);
      onSent(result.conversation, result.message);
      if (file) {
        setDraft("");
        image.clear();
      }
    } catch (error) {
      if (!file) setDraft((current) => restoreDraft(text, current));
      toastError(error instanceof Error ? error.message : "Resposta não enviada.");
    } finally {
      setBusy(false);
    }
  }

  async function patch(update: { status?: "ABERTA" | "FECHADA"; assigneeId?: string | null }, success: string) {
    setBusy(true);
    try {
      onUpdated(await updateConversation(conversation.id, update));
      toastOk(success);
      router.refresh();
    } catch (error) {
      toastError(error instanceof Error ? error.message : "Não foi possível alterar.");
    } finally {
      setBusy(false);
    }
  }

  const closed = conversation.status === "FECHADA";
  const assigneeOptions = [
    { value: UNASSIGNED, label: "Sem atendente" },
    ...attendants.map((attendant) => ({ value: attendant.id, label: attendantName(attendant) })),
  ];

  return (
    <section className="flex min-h-0 flex-col" aria-label={`Conversa: ${conversation.subject}`}>
      <header className="flex flex-wrap items-center justify-between gap-[12px] border-b border-brand-hairline px-[16px] py-[14px] lg:gap-[16px] lg:px-[30px] lg:py-[18px]">
        <div className="min-w-0">
          {/* Só no celular: lá a lista some quando a conversa abre. */}
          <Link
            href={backHref}
            scroll={false}
            className="mb-[8px] inline-flex items-center gap-[6px] font-poppins text-[13px] font-semibold text-brand-orange lg:hidden"
          >
            <span aria-hidden>←</span> Conversas
          </Link>
          <h2 className="truncate font-helvetica text-[20px] font-bold text-white">{conversation.subject}</h2>
          <p className="mt-[4px] font-poppins text-[13px] text-brand-fg-muted">
            {canOpenUsers && conversation.customer.id ? (
              <Link
                href={adminUserHref(conversation.customer.id)}
                prefetch={false}
                title="Abrir a ficha do cliente"
                className={cn("text-white", USER_LINK_CLASS)}
              >
                {conversation.customer.name}
              </Link>
            ) : (
              conversation.customer.name
            )}
            {conversation.customer.username ? ` (@${conversation.customer.username})` : ""}
            {contact.whatsapp ? ` · WhatsApp ${contact.whatsapp}` : ""}
            {contact.discordId ? ` · Discord ${contact.discordId}` : ""}
          </p>
          {conversation.orderReference ? (
            <Link
              href={`/admin/pedidos?busca=${encodeURIComponent(conversation.orderReference)}`}
              className="mt-[4px] inline-block font-poppins text-[13px] text-brand-orange hover:underline"
            >
              Ver pedido {conversation.orderReference}
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-[12px]">
          {!conversation.assignee && currentStaffId ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => patch({ assigneeId: currentStaffId }, "Conversa assumida.")}
              className="h-[36px] rounded-full border border-brand-orange px-[16px] font-poppins text-[13px] font-semibold text-white hover:bg-brand-orange/10 disabled:opacity-60"
            >
              Assumir
            </button>
          ) : null}
          <InlineSelect
            ariaLabel="Atendente da conversa"
            value={conversation.assignee?.id ?? UNASSIGNED}
            options={assigneeOptions}
            disabled={busy}
            // A pílula não define cor própria (na tabela quem define é a coluna).
            className="h-[36px] min-w-[160px] border-white/20 bg-[image:var(--brand-surface-fill)] px-[16px] text-[13px] text-white"
            onValueChange={(value) =>
              patch({ assigneeId: value === UNASSIGNED ? null : value }, "Atendente atualizado.")
            }
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              patch({ status: closed ? "ABERTA" : "FECHADA" }, closed ? "Conversa reaberta." : "Conversa encerrada.")
            }
            className="h-[36px] rounded-full border border-white/20 px-[16px] font-poppins text-[13px] font-semibold text-white hover:bg-white/5 disabled:opacity-60"
          >
            {closed ? "Reabrir" : "Encerrar"}
          </button>
        </div>
      </header>

      {/* O pedido ao lado da conversa (2026-10-20): coluna própria em tela
          larga; abaixo disso, um resumo que abre e fecha acima das mensagens
          (a coluna de 400px espremeria o chat). */}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Observações do cliente (2026-10-27): à vista ao abrir o chat. */}
          <CustomerNotesPanel conversationId={conversation.id} initial={notes} />

          {order ? (
            <details className="group shrink-0 border-b border-brand-hairline 2xl:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-[12px] px-[16px] py-[12px] font-poppins lg:px-[30px] text-[14px] font-semibold text-white hover:bg-white/5">
                <span className="truncate">
                  Pedido {order.purchase.reference}
                  <span className="font-normal text-white/55">
                    {" "}
                    · {order.purchase.items.length} {order.purchase.items.length === 1 ? "item" : "itens"} ·{" "}
                    {order.pill.label}
                  </span>
                </span>
                <span aria-hidden className="text-white/60 transition-transform group-open:rotate-180">
                  ▾
                </span>
              </summary>
              <ChatOrderSummary
                order={order}
                controls={orderControls}
                hideHeading
                className="scrollbar-orange max-h-[calc(34*var(--vh)/100)] overflow-y-auto px-[16px] pb-[18px] lg:px-[30px]"
              />
            </details>
          ) : null}

          <div ref={listRef} className="scrollbar-orange min-h-0 flex-1 overflow-y-auto px-[16px] py-[16px] lg:px-[30px] lg:py-[20px]" aria-live="polite">
            {messages.map((message) => (
              <StaffBubble
                key={message.id}
                message={message}
                imageSrc={message.image ? staffChatImageUrl(conversation.id, message.id) : null}
              />
            ))}
          </div>

          <form onSubmit={handleSend} className="border-t border-brand-hairline px-[12px] py-[12px] lg:px-[30px] lg:py-[18px]">
            {image.previewUrl || image.error ? (
              <div className="mb-[10px]">
                <PendingImage url={image.previewUrl} error={image.error} onRemove={image.clear} />
              </div>
            ) : null}
            <div className="flex items-end gap-[10px] lg:gap-[12px]">
            <AttachImageButton onPick={image.pick} disabled={busy} className="size-[50px] border border-brand-border" />
            <div className="relative flex min-w-0 flex-1">
            {quick.menu}
            <textarea
              {...quick.inputProps}
              value={draft}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                quick.onTyped(event.currentTarget);
              }}
              onPaste={busy ? undefined : image.onPaste}
              onKeyDown={(event) => {
                // Lista do "/" aberta: Enter/Tab escolhem a mensagem, não enviam.
                if (quick.handleKey(event)) return;
                // Enter envia; Shift+Enter quebra linha — o comportamento de todo chat.
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={2000}
              rows={2}
              // `readOnly`, nunca `disabled`: desativar tira o cursor da caixa.
              readOnly={busy && image.file !== null}
              aria-label="Responder como suporte"
              placeholder={
                image.file
                  ? "Legenda (opcional) — Enter envia"
                  : closed
                    ? "Responder reabre a conversa"
                    : quickReplies.length > 0
                      ? "Responder como suporte (Enter envia · / mensagens rápidas · Ctrl+V cola imagem)"
                      : "Responder como suporte (Enter envia · Ctrl+V cola imagem)"
              }
              className="min-h-[50px] min-w-0 flex-1 resize-none rounded-[16px] border border-brand-border bg-[image:var(--brand-surface-fill)] px-[14px] py-[12px] font-poppins text-[15px] lg:px-[20px] text-white outline-none placeholder:text-white/50 focus-visible:border-brand-orange read-only:opacity-60"
            />
            </div>
            <button
              type="submit"
              onMouseDown={keepComposerFocus}
              disabled={busy || (draft.trim() === "" && !image.file)}
              className="h-[50px] shrink-0 rounded-full bg-brand-orange px-[18px] font-poppins text-[15px] font-bold lg:px-[26px] text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              ENVIAR
            </button>
            </div>
          </form>
        </div>

        {order ? (
          <aside
            aria-label={`Pedido ${order.purchase.reference}`}
            className="scrollbar-orange hidden w-[400px] shrink-0 overflow-y-auto border-l border-brand-hairline px-[22px] py-[20px] 2xl:block"
          >
            <ChatOrderSummary order={order} controls={orderControls} />
          </aside>
        ) : null}
      </div>
    </section>
  );
}

function StaffBubble({ message, imageSrc }: { message: StaffMessage; imageSrc: string | null }) {
  const time = listTime(message.createdAt);

  if (message.author === "SISTEMA") {
    return <p className="my-[10px] text-center font-helvetica text-[13px] text-brand-fg-subtle">{message.body} · {time}</p>;
  }

  // No painel, a EQUIPE é "nós": fica à direita, com o rosto de quem respondeu
  // (2026-10-23) — o mesmo que o cliente vê.
  const staff = message.author === "SUPORTE";
  return (
    <div className={cn("mb-[10px] flex items-start gap-[10px]", staff ? "flex-row-reverse" : "justify-start")}>
      {staff ? (
        <span className="mt-[2px]">
          <StaffAvatar name={message.authorName} avatarUrl={safeAvatarPath(message.authorAvatarUrl)} size={32} />
        </span>
      ) : null}
      <div
        className={cn(
          "max-w-[75%] rounded-[12px] px-[14px] py-[10px]",
          staff ? "border border-brand-orange bg-[image:var(--brand-surface-fill)]" : "bg-[#1b1b1b]",
        )}
      >
        <p className="mb-[3px] font-poppins text-[12px] font-semibold text-brand-orange">
          {staff ? message.authorName || "Suporte" : "Cliente"}
          {message.source === "DISCORD" ? <span className="ml-[6px] font-normal text-white/50">via Discord</span> : null}
        </p>
        {imageSrc ? <MessageImage src={imageSrc} /> : null}
        {message.body ? (
          <p
            className={cn(
              "font-poppins text-[15px] leading-[22px] break-words whitespace-pre-wrap text-white",
              imageSrc && "mt-[6px]",
            )}
          >
            <MessageText text={message.body} />
          </p>
        ) : null}
        <p className="mt-[3px] text-right font-helvetica text-[11px] text-white/50">{time}</p>
      </div>
    </div>
  );
}

function Tag({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <span
      className={cn(
        "rounded-full border px-[8px] py-[1px] font-helvetica text-[11px]",
        muted ? "border-white/10 text-white/50" : "border-white/20 text-white/80",
      )}
    >
      {children}
    </span>
  );
}
