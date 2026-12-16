"use client";

import { Bell } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { playChime, useAudioUnlock } from "@/lib/chime";
import { cn } from "@/lib/cn";
import {
  disableNotify,
  enableNotify,
  pageNotificationsOn,
  readNotifyState,
  refreshNotify,
  serverNotifyState,
  subscribeNotify,
} from "./push";
import { useSupportSocket } from "./socket";
import type { ConversationSummary } from "./types";

/**
 * Aviso de RESPOSTA da equipe para o cliente (2026-10-23, pedido do usuário:
 * "notificação de chat pro usuário quando o atendente mandar mensagem, igual o
 * atendente recebe"). O mesmo trio do aviso de venda do painel:
 *
 *   - card no canto, acima do botão do chat, com a prévia e "Abrir";
 *   - som curto (Web Audio, `lib/chime`);
 *   - notificação do NAVEGADOR — só se a pessoa ligou no popup e a aba está em
 *     segundo plano (com a aba à vista, o card basta).
 *
 * O servidor já manda o resumo da conversa (`conversa`) à sala da conta a cada
 * mensagem; aqui só se ESCUTA. Avisa apenas resposta da EQUIPE (`lastAuthor`),
 * nunca a própria mensagem nem aviso do sistema, e não avisa quem já está
 * olhando aquela conversa.
 *
 * Custo: com sessão, o socket do atendimento fica aberto em toda página da loja
 * (antes só com o popup ou a tela do pedido abertos). É uma conexão por aba
 * logada — o preço de o aviso chegar na hora, sem consulta a cada N segundos.
 */

type Summary = ConversationSummary & { lastAuthor?: string | null };


export function useReplyAlerts({
  enabled,
  isViewing,
  onReply,
}: {
  enabled: boolean;
  /** A pessoa já está com esta conversa aberta e à vista? */
  isViewing: (summary: ConversationSummary) => boolean;
  /** Resposta nova (para recontar as não lidas). */
  onReply: () => void;
}) {
  const { socket } = useSupportSocket(enabled);
  const audio = useAudioUnlock();
  const [alert, setAlert] = useState<ConversationSummary | null>(null);
  const seen = useRef(new Set<string>());
  const viewingRef = useRef(isViewing);
  const onReplyRef = useRef(onReply);

  // Confere a inscrição do push uma vez por sessão (conta trocada, inscrição
  // renovada pelo navegador) — ver `refreshNotify`.
  useEffect(() => {
    if (enabled) void refreshNotify({ sync: true });
  }, [enabled]);

  useEffect(() => {
    viewingRef.current = isViewing;
    onReplyRef.current = onReply;
  });

  useEffect(() => {
    if (!socket) return;
    const onUpdate = (raw: Summary) => {
      if (!raw || typeof raw.id !== "string" || raw.lastAuthor !== "SUPORTE" || !raw.unread) return;
      const key = `${raw.id}:${raw.lastMessageAt}`;
      if (seen.current.has(key)) return;
      seen.current.add(key);
      onReplyRef.current();
      if (viewingRef.current(raw) && !document.hidden) return;
      setAlert(raw);
      playChime(audio.current);
      notifyBrowser(raw);
    };
    socket.on("conversa", onUpdate);
    return () => {
      socket.off("conversa", onUpdate);
    };
  }, [socket, audio]);

  // Sem sumir sozinho (2026-12-01, pedido do usuário): fica até fechar ou abrir.
  const dismiss = useCallback(() => setAlert(null), []);
  return { alert, dismiss };
}

/** O card no canto, no mesmo lugar onde o popup abre. */
export function ReplyAlertCard({
  alert,
  onOpen,
  onDismiss,
}: {
  alert: ConversationSummary;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="contact-float fixed right-[16px] bottom-[76px] z-40 w-[340px] max-w-[calc(var(--vw)-32px)] rounded-[20px] border border-brand-orange/60 bg-brand-surface p-[14px] shadow-[0_16px_40px_rgba(0,0,0,.5)] sm:right-[24px] lg:bottom-[104px]"
    >
      <div className="flex items-start gap-[10px]">
        <span aria-hidden className="mt-[2px] text-[18px] leading-none">💬</span>
        <div className="min-w-0 flex-1">
          <p className="font-poppins text-[14px] font-bold text-white">Nova mensagem da equipe</p>
          <p className="mt-[2px] truncate font-helvetica text-[12px] text-brand-fg-subtle">{alert.subject}</p>
          {alert.lastPreview ? (
            <p className="mt-[6px] line-clamp-2 font-poppins text-[13px] leading-[18px] text-white/85">
              {alert.lastPreview}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          className="flex size-[26px] shrink-0 items-center justify-center rounded-full text-[18px] leading-none text-white/60 hover:bg-white/10 hover:text-white"
        >
          ×
        </button>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="mt-[10px] h-[36px] w-full rounded-full bg-[image:var(--brand-orange-gradient)] font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90"
      >
        Abrir conversa
      </button>
    </div>
  );
}

// ───────────────────── notificação do navegador ─────────────────────

/**
 * Aviso DA PÁGINA (aba aberta em segundo plano). Só no modo antigo: com o push
 * ligado quem mostra é o service worker (`public/sw.js`) — os dois juntos
 * duplicariam. Ver `push.ts`.
 */
function notifyBrowser(summary: ConversationSummary) {
  try {
    if (!pageNotificationsOn() || !document.hidden) return;
    const notification = new Notification("Nova mensagem da equipe", {
      body: summary.lastPreview || summary.subject,
      tag: `chat-${summary.id}`,
      icon: "/favicon/192.png",
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Alguns navegadores (Android, iOS) não criam notificação fora de service worker.
  }
}

/** Estado dos avisos + o clique que liga/desliga — popup do chat e chat do pedido. */
function useNotifyToggle() {
  const state = useSyncExternalStore(subscribeNotify, readNotifyState, serverNotifyState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (readNotifyState() === "loading") void refreshNotify();
  }, []);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      if (state === "on") await disableNotify();
      else setError(await enableNotify());
    } finally {
      setBusy(false);
    }
  }

  return { state, busy, error, toggle };
}

/**
 * Convite para ligar os avisos em cima do chat do pedido (2026-12-16, pedido do
 * usuário): quem acabou de pagar sai da página, e o botão só existia no popup
 * do canto. Já ligado, fica a confirmação discreta, com o "desligar".
 */
export function OrderNotifyInvite({ className }: { className?: string }) {
  const { state, busy, error, toggle } = useNotifyToggle();

  if (state === "loading" || state === "unsupported") return null;

  return (
    <div
      className={cn(
        "rounded-[18px] border px-[16px] py-[10px]",
        state === "on" ? "border-white/15 bg-[#070707]" : "border-brand-orange/35 bg-brand-orange/10",
        className,
      )}
    >
      <div className="flex items-center gap-[12px]">
        <Bell aria-hidden className="size-[18px] shrink-0 text-brand-orange" />
        <p role="status" className="min-w-0 flex-1 font-helvetica text-[13px] leading-[18px] text-white/85">
          {state === "ios-install" ? (
            <>
              Para ser avisado no iPhone, toque em <strong>Compartilhar</strong> →{" "}
              <strong>Adicionar à Tela de Início</strong> e abra o site por lá.
            </>
          ) : state === "blocked" ? (
            "Os avisos estão bloqueados. Para receber, libere no cadeado ao lado do endereço do site."
          ) : state === "on" ? (
            "Avisos ligados: você será avisado quando o atendente responder."
          ) : (
            "Quer ser avisado quando o atendente responder?"
          )}
        </p>
        {state === "on" ? (
          <button
            type="button"
            onClick={toggle}
            disabled={busy}
            className="shrink-0 font-helvetica text-[12px] text-brand-fg-subtle underline-offset-[3px] hover:text-white hover:underline disabled:opacity-60"
          >
            {busy ? "Um instante…" : "Desligar"}
          </button>
        ) : null}
        {state === "off" ? (
          <button
            type="button"
            onClick={toggle}
            disabled={busy}
            className="h-[34px] shrink-0 rounded-full bg-[image:var(--brand-orange-gradient)] px-[16px] font-poppins text-[12px] font-bold text-white transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none disabled:opacity-60"
          >
            {busy ? "Um instante…" : "Ativar avisos"}
          </button>
        ) : null}
      </div>
      {/* Bloqueado: o texto acima já explica o que fazer. */}
      {error && state !== "blocked" ? (
        <p role="alert" className="mt-[6px] font-helvetica text-[12px] leading-[16px] text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Liga/desliga os avisos — dentro do popup do chat. O pedido de permissão nasce
 * do CLIQUE (pedir sozinho ao abrir a página é o que faz o navegador bloquear o
 * site). Com push (2026-12-01) o aviso chega com o site fechado, inclusive no
 * celular; no iPhone, só com o site na Tela de Início (regra da Apple).
 */
export function ReplyNotifyToggle() {
  const { state, busy, error, toggle } = useNotifyToggle();

  if (state === "loading" || state === "unsupported") return null;

  if (state === "ios-install") {
    return (
      <p className="font-helvetica text-[12px] leading-[16px] text-brand-fg-subtle">
        Para receber avisos no iPhone: toque em <strong className="text-white/80">Compartilhar</strong> →{" "}
        <strong className="text-white/80">Adicionar à Tela de Início</strong> e abra o site por lá.
      </p>
    );
  }

  return (
    <div className="flex flex-col items-center gap-[4px]">
      <button
        type="button"
        onClick={toggle}
        disabled={state === "blocked" || busy}
        title={state === "blocked" ? "Liberado nas configurações do navegador (cadeado ao lado do endereço)" : undefined}
        className="font-helvetica text-[12px] text-brand-fg-subtle underline-offset-[3px] hover:text-white hover:underline disabled:cursor-not-allowed disabled:no-underline"
      >
        {busy
          ? "Um instante…"
          : state === "on"
            ? "Avisos ligados neste aparelho (desligar)"
            : state === "blocked"
              ? "Avisos bloqueados no navegador"
              : "Avisar quando a equipe responder"}
      </button>
      {error ? (
        <p role="alert" className="font-helvetica text-[11px] text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
