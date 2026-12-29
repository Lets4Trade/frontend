"use client";

import Image from "next/image";
import { skipOptimizer } from "@/lib/imageOptimizer";
import {
  ReplyAlertCard,
  ReplyNotifyToggle,
  useReplyAlerts,
} from "./ReplyAlerts";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { backendAsset } from "@/lib/publicApi";
import { listConversations, unreadCount } from "./api";
import { ConversationThread } from "./ConversationThread";
import { NewConversationForm } from "./NewConversationForm";
import { useSupportSocket } from "./socket";
import type { ChatConfig } from "./chatConfig";
import { FitText } from "@/components/ui/FitText";
import {
  attendantsLabel,
  type Attendant,
  type SupportPresence,
} from "./presenceTypes";
import { listTime, type ConversationSummary } from "./types";
import { usePresence } from "./usePresence";

/**
 * Bolinha de contato flutuante + popup de atendimento (2026-09-15).
 *
 * A bolinha é o botão de contato do Figma (269:488) — que até aqui era só arte
 * na home. Agora vive em toda a loja, menos no checkout (não oferecer saída no
 * meio do pagamento) e no painel (a equipe atende por `/admin/chats`).
 *
 * ── Quem vê o quê ──────────────────────────────────────────────────────────
 * Visitante: o convite para entrar (volta para a mesma página, com o popup
 * aberto) e o WhatsApp. Conversa exige conta — decisão do produto.
 * Logado: as próprias conversas, "nova conversa" e o WhatsApp.
 *
 * ── Custo por visitante ────────────────────────────────────────────────────
 * Fechado, o popup NÃO abre socket. Para quem está logado faz UMA leitura do
 * número de não lidas ao carregar e ao voltar para a aba. O socket só existe com
 * o popup aberto — navegar pela loja não segura conexão no servidor.
 *
 * ── Sessão sem ida ao servidor ─────────────────────────────────────────────
 * "Está logado?" vem do cookie-dica `pt_authed_client` (não-httpOnly, sem
 * segredo). Errar para "logado" só faz a lista voltar 401 e mostrar o convite;
 * nenhum dado é exposto por isso.
 */

type View =
  | { name: "list" }
  | { name: "new" }
  | { name: "thread"; conversation: ConversationSummary };

// `/previa`: a prévia do painel (iframe) mostra a página, não o atendimento.
const HIDDEN_PREFIXES = ["/admin", "/checkout", "/previa"];
/** Âncora que o login devolve para reabrir o popup onde a pessoa estava. */
const OPEN_HASH = "#atendimento";
/**
 * Convite no celular (2026-11-19, pedido do usuário): o botão fica só com as
 * fotos e, um instante depois de abrir a página, ESTICA mostrando o título e o
 * texto do painel ("Precisa de ajuda?") e volta a encolher. Uma vez por
 * página: repetir em loop vira ruído que a pessoa aprende a ignorar.
 */
const PEEK_DELAY_MS = 2500;
/** O convite fica aberto 3 s (2026-11-22, pedido do usuário; era 5 s). */
const PEEK_VISIBLE_MS = 3000;

function subscribeCookies(onChange: () => void) {
  window.addEventListener("focus", onChange);
  return () => window.removeEventListener("focus", onChange);
}
const hasSessionHint = () =>
  /(?:^|;\s*)pt_authed_client=/.test(document.cookie);

export function ContactBubble({
  whatsappHref,
  config,
  presence: initialPresence,
}: {
  whatsappHref?: string;
  config: ChatConfig;
  /**
   * Atendentes online (2026-10-16): com alguém online, o botão mostra as FOTOS
   * deles no lugar da foto do painel, e o status é este — não mais um
   * interruptor manual. Ver `presence.ts`.
   */
  presence: SupportPresence;
}) {
  const pathname = usePathname() ?? "/";
  const hidden = HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  // Botão escondido (painel, checkout) não precisa do status ao vivo.
  const presence = usePresence(initialPresence, !hidden);
  const online = presence.online;
  const showTeam = online && presence.attendants.length > 0;
  const signedIn = useSyncExternalStore(
    subscribeCookies,
    hasSessionHint,
    () => false,
  );

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ name: "list" });
  const [unread, setUnread] = useState(0);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const mobileBubbleRef = useRef<HTMLButtonElement>(null);
  const [peek, setPeek] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // "Lado" do painel = de que lado do TEXTO a bolinha fica (não o lado da tela).
  const iconRight = config.side === "right";

  // Volta do login com `#atendimento`: abre e limpa a âncora.
  useEffect(() => {
    if (window.location.hash === OPEN_HASH) {
      setOpen(true);
      history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }, [pathname]);

  const refreshUnread = useCallback(() => {
    if (!signedIn) return;
    unreadCount()
      .then(setUnread)
      .catch(() => undefined);
  }, [signedIn]);

  useEffect(() => {
    if (hidden || !signedIn) {
      setUnread(0);
      return;
    }
    refreshUnread();
    const onVisible = () =>
      document.visibilityState === "visible" && refreshUnread();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [hidden, signedIn, refreshUnread]);

  const openChat = useCallback(() => setOpen(true), []);

  // Aviso de resposta da equipe (2026-10-23) — ver `ReplyAlerts.tsx`. "Olhando"
  // = a conversa aberta no popup, ou a tela do pedido dela.
  const { alert, dismiss: dismissAlert } = useReplyAlerts({
    enabled: signedIn && !hidden,
    onReply: refreshUnread,
    isViewing: (summary) =>
      (open && view.name === "thread" && view.conversation.id === summary.id) ||
      (!!summary.orderReference &&
        pathname ===
          `/conta/pedidos/${encodeURIComponent(summary.orderReference)}`),
  });

  const close = useCallback(() => {
    setOpen(false);
    setView({ name: "list" });
    refreshUnread();
    // Dois botões (celular e computador), um só à vista: o foco volta ao que
    // aparece — o outro está com `display: none` (sem caixa; `offsetParent` não
    // serve: é sempre nulo em `position: fixed`).
    const visible = [mobileBubbleRef.current, bubbleRef.current].find(
      (button) => button?.getClientRects().length,
    );
    visible?.focus();
  }, [refreshUnread]);

  // O convite do celular: estica, espera e encolhe. Recomeça a cada página.
  // Os timers rodam também no computador (custo nenhum); lá o botão do celular
  // está escondido e o estado não aparece.
  useEffect(() => {
    if (hidden || !config.showBalloon) return;
    const show = window.setTimeout(() => setPeek(true), PEEK_DELAY_MS);
    const hide = window.setTimeout(
      () => setPeek(false),
      PEEK_DELAY_MS + PEEK_VISIBLE_MS,
    );
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
      setPeek(false);
    };
  }, [pathname, hidden, config.showBalloon]);

  // Esc fecha; clique fora não — perder um rascunho por um clique errado é pior.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (hidden) return null;

  const loginHref = `/login?redirect=${encodeURIComponent(`${pathname}${OPEN_HASH}`)}`;
  const statusLabel = online ? "Online agora" : "Offline no momento";
  // Título e texto do painel DENTRO do botão (fechado). Desligado no painel = só a foto.
  const withText = config.showBalloon && !open;
  const centerOnMobile = config.mobileTextAlign === "center";

  return (
    <>
      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Atendimento Lets4Trade"
          className={cn(
            // Celular: o botão encolheu para 48px (2026-11-19), o painel desce junto.
            "chat-panel contact-float fixed bottom-[76px] z-40 flex h-[min(620px,calc(var(--dvh)-108px))] w-[380px] max-w-[calc(var(--vw)-32px)] flex-col overflow-hidden rounded-[22px] border border-brand-border bg-brand-surface shadow-[0_24px_60px_rgba(0,0,0,.6)] lg:bottom-[104px] lg:h-[min(620px,calc(var(--dvh)-128px))]",
            "right-[16px] sm:right-[24px]",
          )}
        >
          {/* Cabeçalho com a mesma foto do botão e o status — quem abre o chat
              sabe na hora se vai ser respondido agora. */}
          <header className="relative shrink-0 overflow-hidden border-b border-brand-hairline px-[16px] pt-[16px] pb-[14px]">
            <span
              aria-hidden
              className="pointer-events-none absolute -top-[60px] left-1/2 h-[120px] w-[260px] -translate-x-1/2 rounded-full bg-brand-orange/25 blur-[40px]"
            />
            <div className="relative flex items-center gap-[12px]">
              {showTeam ? (
                <AttendantStack
                  attendants={presence.attendants}
                  total={presence.total}
                  size={38}
                  max={3}
                />
              ) : (
                <ChatAvatar config={config} size={44} />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-poppins text-[16px] font-semibold text-white">
                  Atendimento Lets4Trade
                </p>
                <p className="mt-[2px] flex items-center gap-[6px] font-helvetica text-[12px] text-brand-fg-muted">
                  <StatusDot online={online} />
                  <span className="truncate">
                    {showTeam
                      ? `${attendantsLabel(presence)} ${presence.total > 1 ? "online" : "online agora"}`
                      : statusLabel}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Fechar atendimento"
                className="flex size-[34px] shrink-0 items-center justify-center rounded-full font-poppins text-[20px] leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
              >
                ×
              </button>
            </div>
            {!online ? (
              <p className="relative mt-[12px] rounded-[12px] border border-red-500/30 bg-red-500/10 px-[12px] py-[8px] font-helvetica text-[12px] leading-[17px] text-white/85">
                {config.offlineText}
              </p>
            ) : null}
          </header>

          {!signedIn ? (
            <SignedOut loginHref={loginHref} />
          ) : view.name === "thread" ? (
            <ConversationThread
              key={view.conversation.id}
              conversation={view.conversation}
              onBack={() => setView({ name: "list" })}
            />
          ) : view.name === "new" ? (
            <NewConversationForm
              onCancel={() => setView({ name: "list" })}
              onCreated={(conversation) =>
                setView({ name: "thread", conversation })
              }
            />
          ) : (
            <ConversationList
              onOpen={(conversation) =>
                setView({ name: "thread", conversation })
              }
              onNew={() => setView({ name: "new" })}
              onUnreadChange={setUnread}
            />
          )}

          {signedIn ? (
            <div className="shrink-0 border-t border-brand-hairline px-[16px] pt-[10px] pb-[2px] text-center">
              <ReplyNotifyToggle />
            </div>
          ) : null}

          {whatsappHref ? (
            <footer className="shrink-0 border-t border-brand-hairline px-[16px] py-[12px]">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-[42px] w-full items-center justify-center gap-[10px] rounded-full border border-[#25d366]/60 bg-[#25d366]/10 font-poppins text-[14px] font-bold text-white transition-colors hover:bg-[#25d366]/20 focus-visible:ring-2 focus-visible:ring-[#25d366] focus-visible:outline-none"
              >
                <Image
                  src="/icons/social/whatsapp.svg"
                  alt=""
                  width={18}
                  height={18}
                  aria-hidden
                  className="size-[18px]"
                />
                FALAR NO WHATSAPP
              </a>
            </footer>
          ) : null}
        </div>
      ) : null}

      {alert && !open ? (
        <ReplyAlertCard
          alert={alert}
          onDismiss={dismissAlert}
          onOpen={() => {
            setView({ name: "thread", conversation: alert });
            setOpen(true);
            dismissAlert();
          }}
        />
      ) : null}

      {/* Botão do atendimento — SEMPRE no canto direito da tela (2026-10-12,
          pedido do usuário). O BOTÃO tem fundo e borda; a BOLINHA (foto) dentro
          dele não. Com o texto ligado no painel ele é uma pílula: bolinha + título
          em negrito + texto, e o "lado" do painel diz de que lado do texto a
          bolinha fica. O pontinho de status vai na PONTA OPOSTA à foto, e o
          texto é sempre alinhado à esquerda. Sem texto, ou aberto (×), é o
          botão redondo com o pontinho no canto. */}
      <button
        ref={bubbleRef}
        type="button"
        onClick={() => (open ? close() : openChat())}
        aria-expanded={open}
        aria-label={
          unread > 0
            ? `Atendimento (${statusLabel}): ${unread} conversa(s) com resposta nova`
            : `Atendimento (${statusLabel})`
        }
        className={cn(
          // Só do `lg` em diante (2026-11-19): no celular quem aparece é o
          // botão compacto logo abaixo.
          "chat-launcher contact-float fixed bottom-[16px] z-40 hidden items-center lg:flex rounded-full border border-white/15 bg-black/60 shadow-[0_10px_30px_rgba(0,0,0,.45)] backdrop-blur-[10.8px] transition-[border-color,transform] duration-[var(--dur-micro,160ms)] hover:scale-[1.03] hover:border-brand-orange/70 focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none sm:bottom-[24px]",
          // Celular centralizado (padrão do painel, 2026-10-15): `inset-x-0` +
          // `mx-auto` + `w-fit` centra sem `translate` — a propriedade
          // `translate` já é usada por `.contact-float` para subir o botão
          // acima da barra de navegação de baixo. Do `lg` em diante, canto direito.
          centerOnMobile
            ? "inset-x-0 mx-auto w-fit lg:right-[24px] lg:left-auto lg:mx-0"
            : "right-[16px] sm:right-[24px]",
          withText
            ? cn(
                "h-[64px] max-w-[min(320px,calc(var(--vw)-32px))] sm:h-[72px]",
                // Foto à direita = a fileira invertida (pontinho · texto · foto).
                // Do lado da foto a borda é curta (a foto redonda enche a ponta);
                // sem foto, o ícone solto pede um pouco mais de respiro.
                iconRight
                  ? cn(
                      "flex-row-reverse pl-[18px]",
                      config.iconUrl || showTeam
                        ? "pr-[6px] sm:pr-[8px]"
                        : "pr-[16px]",
                    )
                  : cn(
                      "pr-[18px]",
                      config.iconUrl || showTeam
                        ? "pl-[6px] sm:pl-[8px]"
                        : "pl-[16px]",
                    ),
              )
            : "size-[64px] shrink-0 justify-center sm:size-[72px]",
          open && "border-brand-orange/70",
        )}
      >
        {open ? (
          <>
            <span
              aria-hidden
              className="font-poppins text-[28px] leading-none text-white"
            >
              ×
            </span>
            <span className="absolute right-[3px] bottom-[3px]">
              <StatusDot online={online} ring />
            </span>
          </>
        ) : (
          <span className="relative shrink-0">
            {/* Com atendentes online (2026-10-16): as fotos deles, sobrepostas.
                Na pílula cabem 3; no botão redondo, 2 (o resto vira "+N").
                Ninguém online: a foto do painel, como antes. */}
            {showTeam ? (
              <AttendantStack
                attendants={presence.attendants}
                total={presence.total}
                size={withText ? 42 : 32}
                max={withText ? 3 : 2}
              />
            ) : (
              // Na pílula sem foto, a caixa do ícone tem o tamanho do desenho:
              // numa caixa de 52px o ícone de 24px sobrava ~14px de cada lado e
              // afastava o texto (relato do usuário).
              <ChatAvatar
                config={config}
                size={withText ? (config.iconUrl ? 52 : 26) : 56}
              />
            )}
            {withText ? null : (
              <span className="absolute right-[1px] bottom-[1px]">
                <StatusDot online={online} ring />
              </span>
            )}
          </span>
        )}
        {withText ? (
          // Vãos diferentes dos dois lados do texto (pedido do usuário): colado
          // na foto (10px), mais folga até o pontinho de status (18px).
          // Celular: centralizado por padrão, escolha do painel (2026-10-15);
          // no desktop segue à esquerda.
          <span
            className={cn(
              "min-w-0 flex-1",
              config.mobileTextAlign === "center"
                ? "text-center lg:text-left"
                : "text-left",
              // Sem ponto (offline), a folga dele também sai.
              iconRight
                ? cn("mr-[10px]", online && "ml-[18px]")
                : cn(online && "mr-[18px]", "ml-[10px]"),
            )}
          >
            <span className="block truncate font-poppins text-[14px] leading-[18px] font-bold text-white">
              {config.title}
            </span>
            <span className="mt-[2px] line-clamp-2 block font-helvetica text-[12px] leading-[16px] text-white/70">
              {config.text}
            </span>
          </span>
        ) : null}
        {withText ? (
          <span className="flex shrink-0 items-center">
            <StatusDot online={online} ring />
          </span>
        ) : null}
        {open ? null : <UnreadBadge count={unread} />}
      </button>

      {/* Celular (2026-11-19): só as fotos dos atendentes (ou a do painel), num
          botão de 48px. SEMPRE à direita (2026-11-22, pedido do usuário — o
          "centro" do painel vale só para o texto do computador): o convite
          abre PARA A ESQUERDA (o texto vem antes da foto, que fica parada na
          borda), some sozinho em 3 s e tem um × para fechar na hora.
          `max-width` + `opacity` no texto; o texto tem largura própria
          (`w-max`), então não se rearruma enquanto a caixa anima. O contêiner
          é que é fixo, para o × poder ficar no canto sem botão dentro de botão. */}
      <div className="contact-float fixed right-[16px] bottom-[max(16px,env(safe-area-inset-bottom))] z-40 lg:hidden">
        <button
          ref={mobileBubbleRef}
          type="button"
          onClick={() => (open ? close() : openChat())}
          aria-expanded={open}
          aria-label={
            unread > 0
              ? `Atendimento (${statusLabel}): ${unread} conversa(s) com resposta nova`
              : `Atendimento (${statusLabel})`
          }
          className={cn(
            "chat-launcher relative flex h-[48px] min-w-[48px] items-center justify-center rounded-full border border-white/15 bg-black/60 p-[5px] shadow-[0_10px_30px_rgba(0,0,0,.45)] backdrop-blur-[10.8px] transition-[border-color] duration-[var(--dur-micro,160ms)] focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none",
            (open || (peek && config.showBalloon)) && "border-brand-orange/70",
            open && "w-[48px] justify-center",
          )}
        >
          {open ? (
            <>
              <span
                aria-hidden
                className="font-poppins text-[24px] leading-none text-white"
              >
                ×
              </span>
              <span className="absolute right-[1px] bottom-[1px]">
                <StatusDot online={online} ring />
              </span>
            </>
          ) : (
            <>
              {config.showBalloon ? (
                <span
                  aria-hidden={!peek}
                  className={cn(
                    "block overflow-hidden text-left transition-[max-width,opacity,margin] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                    // Caixa maior (2026-12-07, pedido do usuário): o texto do
                    // painel cortava em "…". O que ainda não couber diminui a
                    // fonte (`FitText`).
                    peek
                      ? "mr-[10px] ml-[10px] max-w-[min(262px,calc(var(--vw)-120px))] opacity-100"
                      : "max-w-0 opacity-0",
                  )}
                >
                  <span className="block w-max max-w-[min(252px,calc(var(--vw)-130px))]">
                    <FitText min={9} className="block truncate font-poppins text-[13px] leading-[16px] font-bold text-white">
                      {config.title}
                    </FitText>
                    <FitText min={8} className="block truncate font-helvetica text-[11px] leading-[14px] text-white/70">
                      {config.text}
                    </FitText>
                  </span>
                </span>
              ) : null}
              <span className="relative shrink-0">
                {showTeam ? (
                  <AttendantStack
                    attendants={presence.attendants}
                    total={presence.total}
                    size={32}
                    max={3}
                  />
                ) : (
                  <ChatAvatar config={config} size={36} />
                )}
                <span className="absolute -right-[2px] -bottom-[2px]">
                  <StatusDot online={online} ring />
                </span>
              </span>
              <UnreadBadge count={unread} />
            </>
          )}
        </button>
        {/* × do convite: fecha só o aviso (o chat não abre). */}
        {peek && config.showBalloon && !open ? (
          <button
            type="button"
            onClick={() => setPeek(false)}
            aria-label="Fechar aviso do atendimento"
            className="absolute -top-[8px] -left-[8px] flex size-[22px] items-center justify-center rounded-full border border-white/20 bg-black font-poppins text-[14px] leading-none text-white shadow-[0_4px_10px_rgba(0,0,0,.5)] focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
          >
            ×
          </button>
        ) : null}
      </div>
    </>
  );
}

/**
 * Número de conversas com resposta nova, no canto de cima do BOTÃO, como
 * notificação (2026-11-24, pedido do usuário). Antes ficava dentro da caixa
 * da foto e, sem `z-index`, por trás das fotos dos atendentes (que têm
 * `zIndex` próprio) — aparecia só um pedaço atrás delas.
 */
function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -top-[6px] -right-[6px] z-10 flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-brand-orange px-[5px] font-poppins text-[11px] leading-none font-bold text-black shadow-[0_0_0_2px_#000]"
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

/**
 * A BOLINHA dentro do botão: a foto do atendimento (enviada no painel),
 * redonda, ou — sem foto — o ícone de balão. SEM fundo e SEM borda próprios
 * (pedido do usuário, 2026-10-12): quem tem fundo e borda é o botão.
 */
function ChatAvatar({ config, size }: { config: ChatConfig; size: number }) {
  if (config.iconUrl) {
    return (
      <span
        className="relative block shrink-0 overflow-hidden rounded-full"
        style={{ width: size, height: size }}
      >
        <Image
          src={config.iconUrl}
          alt=""
          fill
          sizes={`${size}px`}
          quality={90}
          aria-hidden
          className="object-cover"
        />
      </span>
    );
  }
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size }}
    >
      <Image
        src="/icons/home/chat-dialog.svg"
        alt=""
        width={24}
        height={24}
        aria-hidden
        className="size-[24px]"
      />
    </span>
  );
}

/**
 * Fotos dos atendentes online, sobrepostas (2026-10-16). Até `max` rostos; com
 * mais gente, o último lugar vira "+N". Sem foto na conta, a inicial do nome.
 * O nome vai no `title` (passar o mouse) e no rótulo do botão via status.
 */
export function AttendantStack({
  attendants,
  total,
  size,
  max,
}: {
  attendants: readonly Attendant[];
  total: number;
  size: number;
  max: number;
}) {
  const overflow = total > max;
  const faces = attendants.slice(0, overflow ? max - 1 : max);
  const rest = total - faces.length;
  // Sobreposição menor que antes (32% → 22%, 2026-10-16): cada rosto aparece
  // quase inteiro; o aro separa um do outro.
  const overlap = Math.round(size * 0.22);

  return (
    <span aria-hidden className="flex shrink-0 items-center">
      {faces.map((attendant, index) => {
        const src = backendAsset(attendant.avatarUrl);
        return (
          <span
            key={`${attendant.name}-${index}`}
            title={attendant.name}
            // Aro laranja + folga preta (2026-10-16, "a imagem tá meio ruim"):
            // as fotos têm fundo escuro e sumiam no botão preto, sem separação
            // entre um rosto e o outro.
            className="relative block shrink-0 overflow-hidden rounded-full ring-2 ring-brand-orange ring-offset-2 ring-offset-black"
            style={{
              width: size,
              height: size,
              marginLeft: index === 0 ? 0 : -overlap + 4,
              zIndex: max - index,
            }}
          >
            {src ? (
              // Qualidade 90: a 75 o rosto de 40px fica borrado (ver `qualities`).
              <Image
                src={src}
                unoptimized={skipOptimizer(src)}
                alt=""
                fill
                sizes={`${size}px`}
                quality={90}
                className="object-cover"
              />
            ) : (
              <span
                className="flex size-full items-center justify-center bg-[image:var(--brand-orange-gradient)] font-poppins font-bold text-white uppercase"
                style={{ fontSize: Math.round(size * 0.42) }}
              >
                {attendant.name.charAt(0)}
              </span>
            )}
          </span>
        );
      })}
      {overflow ? (
        <span
          className="relative flex shrink-0 items-center justify-center rounded-full bg-white/15 font-poppins font-bold text-white ring-2 ring-brand-orange/60 ring-offset-2 ring-offset-black backdrop-blur"
          style={{
            width: size,
            height: size,
            marginLeft: -overlap + 4,
            fontSize: Math.round(size * 0.34),
          }}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Verde = atendimento online (pulsa, sem movimento para quem pediu). Offline
 * NÃO tem ponto (2026-10-23, pedido do usuário: o vermelho tirava o convite do
 * botão) — o texto "Offline no momento" no popup já diz.
 */
function StatusDot({
  online,
  ring = false,
}: {
  online: boolean;
  ring?: boolean;
}) {
  if (!online) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-block shrink-0 rounded-full",
        ring ? "size-[14px] ring-2 ring-brand-bg" : "size-[8px]",
        "chat-dot-online bg-[#22c55e]",
      )}
    />
  );
}

function SignedOut({ loginHref }: { loginHref: string }) {
  return (
    // Tela baixa (2026-11-23, "o chat fica cortado"): o MEIO rola, e cabeçalho
    // e rodapé ficam inteiros (`shrink-0`). `my-auto` centra sem cortar o topo
    // quando sobra pouco espaço — `justify-center` num contêiner que rola corta.
    <div className="scrollbar-orange flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="my-auto flex flex-col items-center gap-[14px] px-[24px] py-[16px] text-center">
        <span
          aria-hidden
          className="flex size-[56px] items-center justify-center rounded-full border border-white/10 bg-white/5"
        >
          <Image
            src="/icons/home/chat-dialog.svg"
            alt=""
            width={26}
            height={26}
            className="size-[26px]"
          />
        </span>
        <p className="font-poppins text-[16px] font-semibold text-white">
          Entre para conversar com a equipe
        </p>
        <p className="font-helvetica text-[13px] leading-[19px] text-brand-fg-muted">
          Com a sua conta, as conversas ficam salvas junto dos seus pedidos. Sem
          conta, fale com a gente pelo WhatsApp.
        </p>
        <div className="mt-[4px] flex w-full flex-col gap-[10px]">
          <Link
            href={loginHref}
            className="inline-flex h-[42px] items-center justify-center rounded-full border border-[var(--brand-stroke-soft)] bg-[image:var(--brand-orange-gradient)] px-[28px] font-poppins text-[14px] font-bold text-black transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:ring-offset-2 focus-visible:ring-offset-brand-bg focus-visible:outline-none"
          >
            ENTRAR
          </Link>
          <Link
            href="/criar-conta"
            className="inline-flex h-[42px] items-center justify-center rounded-full border border-brand-border px-[28px] font-poppins text-[14px] font-bold text-white transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
          >
            CRIAR CONTA
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * As conversas da pessoa, a mais movimentada primeiro, 20 por vez.
 *
 * Com o popup aberto, o socket entrega o resumo de cada conversa que muda
 * (`conversa`) — a linha sobe para o topo e acende sem recarregar a lista.
 */
function ConversationList({
  onOpen,
  onNew,
  onUnreadChange,
}: {
  onOpen: (conversation: ConversationSummary) => void;
  onNew: () => void;
  onUnreadChange: (count: number) => void;
}) {
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { socket } = useSupportSocket(true);

  const load = useCallback((nextPage: number) => {
    setLoading(true);
    listConversations(nextPage)
      .then((data) => {
        setItems((current) =>
          nextPage === 1
            ? data.items
            : [
                ...current,
                ...data.items.filter(
                  (item) => !current.some((c) => c.id === item.id),
                ),
              ],
        );
        setTotal(data.total);
        setPage(nextPage);
        setError(null);
      })
      .catch(() => setError("Não foi possível carregar suas conversas."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(1);
  }, [load]);

  useEffect(() => {
    onUnreadChange(items.filter((item) => item.unread).length);
  }, [items, onUnreadChange]);

  useEffect(() => {
    if (!socket) return;
    const onUpdate = (summary: ConversationSummary) => {
      setItems((current) => [
        summary,
        ...current.filter((item) => item.id !== summary.id),
      ]);
    };
    socket.on("conversa", onUpdate);
    return () => {
      socket.off("conversa", onUpdate);
    };
  }, [socket]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-orange min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <p
            role="alert"
            className="px-[16px] pt-[24px] text-center font-helvetica text-[13px] text-red-9"
          >
            {error}
          </p>
        ) : items.length === 0 && !loading ? (
          <div className="flex flex-col items-center gap-[10px] px-[24px] pt-[40px] text-center">
            <span aria-hidden className="text-[28px]">
              👋
            </span>
            <p className="font-poppins text-[15px] font-semibold text-white">
              Como podemos ajudar?
            </p>
            <p className="font-helvetica text-[13px] leading-[19px] text-brand-fg-muted">
              Abra uma conversa para falar com a equipe sobre uma compra, uma
              venda ou qualquer dúvida.
            </p>
          </div>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpen(item)}
                  className="flex w-full items-start gap-[10px] border-b border-brand-hairline px-[16px] py-[12px] text-left transition-colors hover:bg-white/5 focus-visible:bg-white/5 focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-[6px] size-[8px] shrink-0 rounded-full",
                      item.unread ? "bg-brand-orange" : "bg-transparent",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-[8px]">
                      <span
                        className={cn(
                          "truncate font-poppins text-[14px] text-white",
                          item.unread ? "font-bold" : "font-semibold",
                        )}
                      >
                        {item.subject}
                      </span>
                      <span className="shrink-0 font-helvetica text-[11px] text-brand-fg-subtle">
                        {listTime(item.lastMessageAt)}
                      </span>
                    </span>
                    <span className="mt-[2px] block truncate font-helvetica text-[12px] text-brand-fg-muted">
                      {item.lastPreview || " "}
                    </span>
                    <span className="mt-[4px] flex gap-[6px]">
                      {item.orderReference ? (
                        <span className="rounded-full border border-white/15 px-[8px] py-[1px] font-helvetica text-[10px] text-white/70">
                          Pedido {item.orderReference}
                        </span>
                      ) : null}
                      {item.status === "FECHADA" ? (
                        <span className="rounded-full border border-white/15 px-[8px] py-[1px] font-helvetica text-[10px] text-white/50">
                          Encerrada
                        </span>
                      ) : null}
                    </span>
                    {item.unread ? (
                      <span className="sr-only">Resposta nova</span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {items.length < total ? (
          <div className="px-[16px] py-[10px] text-center">
            <button
              type="button"
              onClick={() => load(page + 1)}
              disabled={loading}
              className="font-poppins text-[13px] font-semibold text-brand-orange hover:underline disabled:opacity-60"
            >
              {loading ? "Carregando…" : "Ver conversas mais antigas"}
            </button>
          </div>
        ) : null}
      </div>

      <div className="border-t border-brand-hairline px-[16px] py-[12px]">
        <Button
          variant="outline"
          fullWidth
          className="h-[42px] text-[14px]"
          onClick={onNew}
        >
          + NOVA CONVERSA
        </Button>
      </div>
    </div>
  );
}
