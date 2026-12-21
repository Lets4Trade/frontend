"use client";

import Link from "next/link";
import { customerOrderChatHref } from "@/features/orders/orderChatHref";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { formatBrl as formatCents, paidOrderHref } from "@/features/payment/types";
import { trackPurchase } from "@/features/consent/gtag";
import type { PurchaseUserData } from "@/features/consent/purchaseUserData";
import { useSupportSocket } from "@/features/support/socket";
import { fetchPaymentStatus, payPayment, sandboxPayPix } from "./api";
import type { PaymentView } from "./types";
import { settleOpenPayment } from "@/features/cart/settleOpenPayments";
import { useCartHydrated } from "@/features/cart/store";

/** Fallback: socket fora do ar → a tela pergunta "já pagou?" nesse ritmo. */
const POLL_MS = 5000;
/**
 * Socket no ar → só uma conferência de segurança nesse ritmo. O socket só sabe
 * o que o SERVIDOR sabe, e o servidor fica sabendo pelo webhook da Cielo: se o
 * webhook falhar (URL/segredo errados no painel, API fora no instante do aviso),
 * sem esta conferência a tela ficaria parada até o PIX vencer. `0` desliga.
 * 10 s (2026-12-08): com 30 s, sem webhook, o PIX pago demorava mais que no
 * polling antigo de 5 s.
 */
const SAFETY_POLL_MS = 10_000;

/** Só o alfabeto do base64 — o QR vai para um `src` de imagem. */
const BASE64 = /^[A-Za-z0-9+/=]+$/;

/**
 * Coluna esquerda de `/pagamento/[id]` (2026-09-24): o que fazer AGORA com este
 * pagamento.
 *
 * Enquanto está PENDENTE (PIX gerado, cartão em análise), a confirmação chega
 * pelo WEBSOCKET (2026-12-08, pedido do usuário): o webhook da Cielo confirma no
 * servidor, o servidor manda o sinal `pedidos` para a sala do dono e a tela relê
 * na hora. É o mesmo socket do chat (um por aba), nenhuma conexão nova; o sinal
 * não leva dado — a leitura é a rota autenticada de sempre.
 *
 * Consulta periódica (`/status`, que pergunta à Cielo) é só FALLBACK:
 * - socket fora do ar → a cada 5 s, como era antes;
 * - socket no ar → conferência a cada 10 s, para o caso de o webhook não chegar;
 * - e uma consulta logo ao abrir a tela.
 * Também relê ao reconectar o socket (o sinal pode ter se perdido na queda) e
 * ao voltar para a aba (cliente voltando do app do banco). Aba escondida não
 * consulta.
 */
export function PaymentStatusClient({
  initial,
  userData = null,
}: {
  initial: PaymentView;
  /** Hashes do e-mail/telefone do comprador, para a conversão do Google Ads. */
  userData?: PurchaseUserData | null;
}) {
  const [payment, setPayment] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pending = payment.status === "PENDING";
  const { socket, status: socketStatus } = useSupportSocket(pending);
  const cartReady = useCartHydrated();

  // Confirmado: as linhas deste pagamento saem do carrinho (2026-12-13 — até
  // aqui o carrinho fica, para quem volta sem pagar). Espera o carrinho ser
  // lido do armazenamento, senão a leitura depois traria as linhas de volta.
  useEffect(() => {
    if (cartReady) settleOpenPayment(payment);
  }, [cartReady, payment]);
  const live = socketStatus === "online";

  const refresh = useCallback(async () => {
    const result = await fetchPaymentStatus(payment.id);
    if (result.ok) setPayment(result.payment);
  }, [payment.id]);

  // Principal: sinal do servidor pelo socket (agrupado em 300 ms).
  useEffect(() => {
    if (!pending || !socket) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connectedOnce = socket.connected;
    const onSignal = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 300);
    };
    const onConnect = () => {
      if (connectedOnce) onSignal();
      connectedOnce = true;
    };
    socket.on("pedidos", onSignal);
    socket.on("connect", onConnect);
    return () => {
      clearTimeout(timer);
      socket.off("pedidos", onSignal);
      socket.off("connect", onConnect);
    };
  }, [pending, socket, refresh]);

  // Fallback: consulta periódica — rápida sem socket, de segurança com ele.
  useEffect(() => {
    if (!pending) return;
    const every = live ? SAFETY_POLL_MS : POLL_MS;
    if (every <= 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, every);
    return () => window.clearInterval(timer);
  }, [pending, live, refresh]);

  // Ao abrir: o servidor entregou o estado do BANCO; pergunta à Cielo já, sem
  // esperar o primeiro intervalo (cliente que pagou e voltou/recarregou).
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
    // Só na montagem: depois, socket e intervalos cuidam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Voltou para a aba (ex.: pagou no app do banco no mesmo celular): relê já.
  useEffect(() => {
    if (!pending) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [pending, refresh]);

  async function payWithPix() {
    setBusy(true);
    setError(null);
    const result = await payPayment(payment.id, { method: "PIX" });
    setBusy(false);
    if (result.ok) setPayment(result.payment);
    else setError(result.message);
  }

  async function simulatePix() {
    setBusy(true);
    const result = await sandboxPayPix(payment.id);
    setBusy(false);
    if (result.ok) setPayment(result.payment);
    else setError(result.message);
  }

  return (
    <div className="w-full max-w-[476px]">
      <h1 className="font-poppins text-[22px] leading-[28px] font-semibold tracking-[-0.44px] text-white">
        Pagamento
      </h1>
      <div aria-hidden className="mt-[15px] h-px w-full bg-white/25" />

      <div className="mt-[28px]" aria-live="polite">
        {payment.status === "PAID" ? (
          <Paid payment={payment} userData={userData} />
        ) : payment.status === "EXPIRED" ? (
          <Notice title="O prazo para pagar acabou">
            Os pedidos foram cancelados e as Lets Coins usadas voltaram para o seu
            saldo. Monte o carrinho de novo quando quiser.
          </Notice>
        ) : payment.status === "REFUNDED" ? (
          <Notice title="Pagamento estornado">
            O valor foi devolvido ao meio de pagamento usado. Dúvidas? Fale com o
            suporte.
          </Notice>
        ) : payment.status === "FAILED" ? (
          <Failed payment={payment} busy={busy} onPix={payWithPix} />
        ) : payment.pix?.code ? (
          <Pix payment={payment} busy={busy} onSimulate={simulatePix} />
        ) : payment.redirectUrl ? (
          <Notice title="Confirme no seu banco">
            Para aprovar o débito, o seu banco precisa confirmar a compra.
            <a
              href={payment.redirectUrl}
              className="mt-[20px] flex h-[50px] w-full items-center justify-center rounded-full border border-[var(--brand-stroke-soft)] bg-[image:var(--brand-orange-gradient)] font-poppins text-[16px] font-bold tracking-[0.16px] text-black transition-opacity hover:opacity-90"
            >
              CONTINUAR NO BANCO
            </a>
          </Notice>
        ) : (
          <Notice title="Pagamento em análise">
            A operadora está conferindo a compra. Esta tela atualiza sozinha. Em
            geral leva poucos minutos.
            {/* Prazo do pedido (2026-11-27): antes a tela não dizia até quando
                esperava, e o cliente só descobria no "O prazo para pagar acabou". */}
            <Countdown until={payment.expiresAt} />
          </Notice>
        )}
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-[25px] rounded-2xl border border-red-9/40 bg-red-9/10 px-4 py-3 text-center font-helvetica text-[14px] text-red-9"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Segundos que a confirmação fica na tela antes de abrir o chat. */
const REDIRECT_SECONDS = 3;

/**
 * Confirmação do pagamento (2026-10-16, pedido do usuário): a tela de
 * "Pagamento aprovado" APARECE, com o aviso de que vai abrir o chat com o
 * atendente e a contagem; no fim, vai sozinha para a tela do pedido (que é a
 * conversa com a equipe). O botão leva na hora.
 *
 * `replace` e não `push`: o "voltar" do navegador não cai de novo num
 * pagamento já resolvido.
 */
function Paid({ payment, userData }: { payment: PaymentView; userData: PurchaseUserData | null }) {
  const router = useRouter();
  const href = paidOrderHref(payment);
  const [left, setLeft] = useState(REDIRECT_SECONDS);

  // Conversão de compra no Google Ads/GA4 (2026-11-03). Não faz nada sem o
  // Google tag carregado (sem ID ou sem consentimento).
  useEffect(() => {
    trackPurchase({ id: payment.id, amountCents: payment.amountCents, userData });
  }, [payment.id, payment.amountCents, userData]);

  useEffect(() => {
    if (!href) return;
    const timer = window.setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [href]);

  useEffect(() => {
    if (href && left === 0) router.replace(href);
  }, [href, left, router]);

  return (
    <>
      <p className="bg-[image:var(--brand-orange-gradient)] bg-clip-text font-poppins text-[26px] leading-[36px] font-bold text-transparent">
        Pagamento aprovado!
      </p>
      <p className="mt-[12px] font-helvetica text-[16px] leading-[24px] text-brand-fg-muted">
        {payment.card
          ? `${payment.card.brand ?? "Cartão"} final ${payment.card.last4}${
              payment.card.installments > 1 ? ` em ${payment.card.installments}x` : ""
            }. `
          : ""}
        Seu pedido já está na fila de entrega.
      </p>

      {href ? (
        <div className="mt-[22px] rounded-[18px] border border-white/10 bg-white/[0.03] px-[20px] py-[16px]">
          <p role="status" className="font-poppins text-[15px] font-semibold text-white">
            {left > 0
              ? `Abrindo o chat com o atendente em ${left}s…`
              : "Abrindo o chat com o atendente…"}
          </p>
          <p className="mt-[4px] font-helvetica text-[13px] leading-[18px] text-brand-fg-subtle">
            É por lá que a equipe combina a entrega com você.
          </p>
          {/* Barra que esvazia junto com a contagem. */}
          <div aria-hidden className="mt-[12px] h-[4px] overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[image:var(--brand-orange-gradient)] transition-[width] duration-1000 ease-linear"
              style={{ width: `${(left / REDIRECT_SECONDS) * 100}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => router.replace(href)}
            className="mt-[16px] flex h-[50px] w-full items-center justify-center rounded-full border border-[var(--brand-stroke-soft)] bg-[image:var(--brand-orange-gradient)] font-poppins text-[16px] font-bold tracking-[0.16px] text-black transition-opacity hover:opacity-90"
          >
            FALAR COM O ATENDENTE AGORA
          </button>
        </div>
      ) : null}

      <ul className="mt-[25px] flex flex-col gap-[10px]">
        {/* Um link por PEDIDO (2026-10-16): as linhas são produtos, e os
            produtos de um pedido repetem o código dele. */}
        {byReference(payment.orders).map((order) => (
          <li key={order.reference}>
            <Link
              href={customerOrderChatHref(order.reference)}
              className="brand-ring flex min-h-[50px] items-center justify-between rounded-[25px] bg-[image:var(--brand-surface-fill)] px-[25px] py-[12px] font-poppins text-[15px] leading-[20px] text-white transition-opacity hover:opacity-90"
            >
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{order.label}</span>
              <span className="ml-[15px] shrink-0 font-bold">{order.reference}</span>
            </Link>
          </li>
        ))}
      </ul>

      <Link
        href="/conta/pedidos"
        className="mt-[18px] flex h-[44px] w-full items-center justify-center rounded-full border border-brand-border font-poppins text-[14px] font-bold text-white/80 transition-colors hover:text-white"
      >
        VER MEUS PEDIDOS
      </Link>
    </>
  );
}

function Pix({
  payment,
  busy,
  onSimulate,
}: {
  payment: PaymentView;
  busy: boolean;
  onSimulate: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const now = useNow();
  const qr = payment.pix?.qrBase64 && BASE64.test(payment.pix.qrBase64) ? payment.pix.qrBase64 : null;
  const code = payment.pix?.code ?? "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Sem permissão de área de transferência: o campo continua selecionável.
    }
  }

  // Prazo encerrado, pagamento ainda pendente (2026-12-17): o QR já venceu na
  // Cielo, mas o backend espera até 10 min a confirmação de quem pagou no fim
  // (`PIX_CONFIRMATION_GRACE_MINUTES`). Mostrar o código vencido levaria o
  // cliente a tentar pagar de novo e receber erro no banco. A tela continua
  // consultando e troca sozinha para "pago" ou "prazo acabou".
  if (now !== null && new Date(payment.expiresAt).getTime() <= now) {
    return (
      <Notice title="Aguardando a confirmação do banco">
        O prazo para pagar este código acabou. Se você já pagou, aguarde: a
        confirmação pode levar alguns minutos e aparece aqui sozinha. Não pague
        este código de novo.
      </Notice>
    );
  }

  return (
    <>
      <p className="font-poppins text-[18px] font-bold text-white">
        Pague {formatCents(payment.amountCents)} com PIX
      </p>
      <Countdown until={payment.expiresAt} />

      {qr ? (
        // `<img>` e não `next/image`: é um data URL gerado pela Cielo, não há o
        // que otimizar nem host para autorizar.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`data:image/png;base64,${qr}`}
          alt="QR Code do PIX"
          width={240}
          height={240}
          className="mx-auto mt-[20px] size-[240px] rounded-[15px] bg-white p-[10px]"
        />
      ) : null}

      <label className="mt-[20px] block font-helvetica text-[14px] font-bold text-white/80" htmlFor="pix-code">
        PIX copia e cola
      </label>
      <div className="mt-[8px] flex gap-[10px]">
        <input
          id="pix-code"
          readOnly
          value={code}
          onFocus={(event) => event.currentTarget.select()}
          className="h-[50px] min-w-0 flex-1 rounded-full border border-brand-border bg-[image:var(--brand-surface-fill)] px-[20px] font-poppins text-[14px] text-white outline-none"
        />
        <button
          type="button"
          onClick={copy}
          className="h-[50px] w-[120px] shrink-0 rounded-full border border-[var(--brand-stroke-soft)] bg-[image:var(--brand-orange-gradient)] font-poppins text-[14px] font-bold text-black transition-opacity hover:opacity-90"
        >
          {copied ? "COPIADO!" : "COPIAR"}
        </button>
      </div>

      <p className="mt-[15px] font-helvetica text-[14px] leading-[20px] text-brand-placeholder">
        Abra o app do seu banco, escolha PIX e escaneie o código ou cole o texto.
        A confirmação aparece aqui sozinha.
      </p>

      {process.env.NODE_ENV !== "production" ? (
        <button
          type="button"
          disabled={busy}
          onClick={onSimulate}
          className="mt-[20px] h-[40px] w-full rounded-full border border-dashed border-white/30 font-poppins text-[13px] text-white/70 hover:text-white disabled:opacity-50"
        >
          SIMULAR PAGAMENTO (SANDBOX)
        </button>
      ) : null}
    </>
  );
}

function Failed({
  payment,
  busy,
  onPix,
}: {
  payment: PaymentView;
  busy: boolean;
  onPix: () => void;
}) {
  const now = useNow();
  const canRetry =
    payment.attemptsLeft > 0 && now !== null && new Date(payment.expiresAt).getTime() > now;

  return (
    <Notice title="Pagamento não aprovado">
      {payment.lastError ?? "A operadora não aprovou o pagamento."}
      {canRetry ? (
        <>
          <span className="mt-[10px] block">
            Seus pedidos continuam reservados até o prazo acabar. Você pode pagar
            com PIX agora:
          </span>
          <Countdown until={payment.expiresAt} />
          <button
            type="button"
            disabled={busy}
            onClick={onPix}
            className="mt-[20px] flex h-[50px] w-full items-center justify-center rounded-full border border-[var(--brand-stroke-soft)] bg-[image:var(--brand-orange-gradient)] font-poppins text-[16px] font-bold tracking-[0.16px] text-black transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "GERANDO PIX..." : "PAGAR COM PIX"}
          </button>
        </>
      ) : null}
    </Notice>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-[15px] border border-white/10 bg-[image:var(--brand-surface-fill)] px-[25px] py-[20px]">
      <p className="font-poppins text-[18px] font-bold text-white">{title}</p>
      <div className="mt-[8px] font-helvetica text-[16px] leading-[24px] text-brand-fg-muted">{children}</div>
    </div>
  );
}

/**
 * Relógio compartilhado, de segundo em segundo, como fonte EXTERNA do React.
 *
 * `null` no servidor e na hidratação: o relógio de lá e o daqui dariam textos
 * diferentes. Um intervalo só para todos os contadores da tela, e só enquanto
 * houver alguém ouvindo.
 */
const clock = {
  now: null as number | null,
  timer: 0,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    clock.listeners.add(listener);
    if (clock.listeners.size === 1) {
      clock.now = Date.now();
      clock.timer = window.setInterval(() => {
        clock.now = Date.now();
        clock.listeners.forEach((notify) => notify());
      }, 1000);
    }
    return () => {
      clock.listeners.delete(listener);
      if (clock.listeners.size === 0) window.clearInterval(clock.timer);
    };
  },
};

function useNow() {
  return useSyncExternalStore(
    clock.subscribe,
    () => clock.now,
    () => null,
  );
}

/** "Expira em 12:34" — o prazo do PEDIDO, que é o que cancela a reserva. */
function Countdown({ until }: { until: string }) {
  const target = new Date(until).getTime();
  const now = useNow();

  if (now === null) return <p className="mt-[6px] h-[20px]" />;

  const left = Math.max(0, Math.floor((target - now) / 1000));
  const minutes = String(Math.floor(left / 60)).padStart(2, "0");
  const seconds = String(left % 60).padStart(2, "0");

  return (
    <p className="mt-[6px] font-helvetica text-[14px] text-brand-placeholder" role="timer">
      {left > 0 ? (
        <>
          Expira em <strong className="font-bold text-white">{minutes}:{seconds}</strong>
        </>
      ) : (
        "Prazo encerrado"
      )}
    </p>
  );
}

/** Produtos → um item por pedido: o nome do único produto, ou "N itens". */
function byReference(lines: PaymentView["orders"]) {
  const groups = new Map<string, string[]>();
  for (const line of lines) groups.set(line.reference, [...(groups.get(line.reference) ?? []), line.productName]);
  return [...groups].map(([reference, names]) => ({
    reference,
    label: names.length === 1 ? names[0] : `${names.length} itens`,
  }));
}
