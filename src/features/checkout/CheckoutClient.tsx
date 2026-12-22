"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import {
  cartRowKey,
  formatCents,
  itemCount,
  subtotalCents,
  useCart,
  useCartHydrated,
} from "@/features/cart/store";
import { cartGifts, type PublicGift } from "@/features/gifts/cartGifts";
import { GiftSummary } from "@/features/gifts/GiftSummary";
import type { LoyaltySummary } from "@/features/loyalty/data";
import { couponDiscount } from "@/features/pricing/coupon";
import { allocateCoins } from "@/features/pricing/gift";
import { tierArt } from "@/features/loyalty/tiers";
import { CartChangesNotice } from "@/features/cart/CartChangesNotice";
import { CartRow } from "@/features/cart/CartRow";
import { refreshCart } from "@/features/cart/refreshCart";
import { CashbackSummary } from "@/features/cart/CashbackSummary";
import { estimateCashback } from "@/features/cart/cashback";
import {
  CheckoutSidePanel,
  PanelReferencesRow,
} from "./CheckoutPanel";
import {
  fetchSopToken,
  payPayment,
  reportCheckoutEvent,
  type PaymentCallResult,
  type SopCardPayload,
  type ThreeDsPayload,
  type ThreeDsSkipReason,
} from "@/features/payment/api";
import { SopError, tokenizeCardWithRetry } from "@/features/payment/silentOrderPost";
import { authenticateCredit, CHALLENGE_CLOSED_DETAIL, ThreeDsError, type ThreeDsErrorCode } from "@/features/payment/threeDs";
import {
  cartSignature,
  clearPendingPayment,
  readPendingPayment,
  savePendingPayment,
} from "@/features/payment/pendingPayment";
import { forgetOpenPayment, rememberOpenPayment } from "@/features/cart/openPayments";
import {
  CREDIT_CARD_FEE_BPS,
  DEFAULT_MIN_INSTALLMENT_CENTS,
  MAX_INSTALLMENTS,
  cardFeeCents,
  maxInstallmentsFor,
} from "@/features/payment/types";
import { runAction } from "@/lib/safeAction";
import { hashString, selectionKey } from "@/features/cart/lineId";
import {
  checkoutAction,
  previewCouponAction,
  type AppliedCoupon,
  type CheckoutLine,
  type CheckoutResult,
} from "./actions";
import { CHECKOUT_LOGIN_HREF } from "./loginHref";
import { cardSchema, pixSchema, savedCardSchema } from "./schema";
import { billingSchema, type Billing } from "./billing";
import { BillingFields } from "./BillingFields";
import { NEW_CARD, SaveCardCheckbox, SavedCardPicker } from "./SavedCardPicker";
import { CopyOrderButton } from "./CopyOrderButton";
import { orderText, whatsappWithText } from "./orderText";
import type { SavedCard } from "@/features/payment/savedCards";
import { cartLineCents, type PricedLine } from "@/features/cart/lineCents";
import { gameHref } from "@/features/game/href";

/**
 * Cotação de reserva da Lets Coin, em centavos.
 *
 * O valor REAL vem do backend (`loyalty.coinCents`), que é quem define o
 * programa. Este só entra quando não há sessão — e aí o saldo é zero e a
 * cotação não chega a ser usada para nada. Manter os dois evita um `?? 10`
 * espalhado por quatro contas.
 */
const FALLBACK_COIN_CENTS = 1;

/** A moeda dourada com o "4" — a arte da Lets Coin que a home já usa. */
const LETS_COIN_ICON = "/images/home/emblema-4.png";

/**
 * PIX primeiro e já marcado; crédito com taxa (2026-10-27, pedido do usuário).
 * O débito saiu — o backend também o recusa, senão seria o cartão sem taxa.
 */
type Method = "pix" | "credit";
type FieldErrors = Record<string, string>;

/**
 * Checkout (Figma 2568:1505) — formulário à esquerda, resumo do pedido à
 * direita.
 *
 * As duas colunas são um componente só porque compartilham estado: as Lets
 * Coins escolhidas à esquerda mudam o desconto e o total à direita, e o total
 * muda o rótulo do botão e as parcelas de volta à esquerda. Separá-las exigiria
 * levantar esse estado para um contexto só para reuni-lo de novo.
 *
 * ── Pagamento (Cielo, 2026-09-24) ─────────────────────────────────────────
 * Dois passos. (1) `checkoutAction` cria os pedidos e o `Payment` — o VALOR é
 * decidido lá, no backend. (2) O navegador cobra esse pagamento direto na API
 * (`payPayment`): o cartão vai do navegador ao backend e dele à Cielo, sem
 * passar pelo servidor do Next e sem ser gravado em lugar nenhum. O débito
 * autentica antes no banco (3DS, `authenticateDebit`).
 *
 * Recusa não recria o pedido: a próxima tentativa cobra o MESMO pagamento
 * (`pendingPayment.ts`). Aprovado na hora, o carrinho é esvaziado; PIX gerado
 * ou banco aberto, o carrinho FICA até o pagamento ser confirmado (2026-12-13,
 * `cart/openPayments.ts`). Nos dois casos a pessoa segue para `/pagamento/[id]`.
 */
export function CheckoutClient({
  loyalty,
  gifts = [],
  whatsappHref,
  referencesHref,
  installmentLimit = MAX_INSTALLMENTS,
  minInstallmentCents = DEFAULT_MIN_INSTALLMENT_CENTS,
  minOrderCents = 0,
  savedCards = [],
  gameNames = {},
  customerName,
}: {
  /** slug → nome do jogo, para o texto do "COPIAR PEDIDO" (2026-11-22). */
  gameNames?: Record<string, string>;
  /** Nome de quem está logado, idem. */
  customerName?: string;
  /** Cartões salvos da conta (2026-11-02) — sem o token, ver `payment/savedCards.ts`. */
  savedCards?: SavedCard[];
  loyalty: LoyaltySummary | null;
  /** Regras de brinde ligadas (2026-10-12) — ver `features/gifts`. */
  gifts?: PublicGift[];
  /**
   * `https://wa.me/<dígitos>` do canal oficial, ou nada. Ausente, o convite
   * "fechar pelo WhatsApp" não aparece — ele apontava para `#` e não fazia
   * nada, justo no momento da compra.
   */
  whatsappHref?: string;
  /** Vídeo de referências no YouTube (`getReferencesVideoHref`), ou nada. */
  referencesHref?: string | null;
  /**
   * Máximo de parcelas da loja (Configurações → Pagamento, 2026-10-28). Só
   * corta a lista; o backend recusa acima do limite de qualquer jeito.
   */
  installmentLimit?: number;
  /** Parcela mínima da loja, em centavos (Configurações → Pagamento, 2026-11-03). Só prévia. */
  minInstallmentCents?: number;
  /**
   * Compra mínima da loja, em centavos (Configurações → Pagamento,
   * 2026-11-30); 0 = sem. Só AVISA e trava o botão — quem recusa é o backend.
   */
  minOrderCents?: number;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  const items = useCart((state) => state.items);
  const clear = useCart((state) => state.clear);
  const hydrated = useCartHydrated();

  // Preço de agora ao abrir (2026-12-22); no PAGAR é conferido de novo.
  useEffect(() => {
    if (hydrated) void refreshCart();
  }, [hydrated]);

  const [method, setMethod] = useState<Method>("pix");
  // Cartão salvo (2026-11-02): já vem escolhido o último usado, se válido.
  // Crédito só com 3DS (2026-12-09, pedido do usuário): o cartão salvo não tem
  // número no navegador para a verificação do banco, então sai do checkout (o
  // backend também recusa). Voltar = `SAVED_CARDS_ENABLED = true`.
  const [cards, setCards] = useState<SavedCard[]>(SAVED_CARDS_ENABLED ? savedCards : []);
  const [cardChoice, setCardChoice] = useState<string>(
    () => (SAVED_CARDS_ENABLED ? savedCards.find((card) => !card.expired)?.id : undefined) ?? NEW_CARD,
  );
  const [saveCard, setSaveCard] = useState(false);
  const usingSavedCard =
    method !== "pix" && cardChoice !== NEW_CARD && cards.some((card) => card.id === cardChoice && !card.expired);

  function forgetCard(id: string) {
    const rest = cards.filter((card) => card.id !== id);
    setCards(rest);
    if (cardChoice === id) setCardChoice(rest.find((card) => !card.expired)?.id ?? NEW_CARD);
  }
  // Lets Coins é SIM ou NÃO (2026-10-27, pedido do usuário): sim usa o máximo
  // possível, e já vem marcado. Quanto é "o máximo" sai de `maxCoins`, que
  // acompanha carrinho e cupom sozinho.
  const [useCoins, setUseCoins] = useState(true);
  const [installments, setInstallments] = useState(1);
  // Cupom (2026-10-12): o que o backend validou na prévia; a conta é refeita
  // aqui com a mesma `couponDiscount` quando quantidades ou coins mudam.
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [couponNote, setCouponNote] = useState<string | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const subtotal = subtotalCents(items);
  // Compra mínima (2026-11-30): sobre o subtotal dos itens, como no backend.
  const missingForMinimum = minOrderCents > 0 && items.length > 0 ? Math.max(minOrderCents - subtotal, 0) : 0;
  const coinCents = loyalty?.coinCents || FALLBACK_COIN_CENTS;

  /**
   * Cupom primeiro (a mesma ordem do backend): quanto ele abate de cada linha.
   * Se o carrinho mudou e o cupom deixou de valer (abaixo do mínimo, item
   * elegível removido), o desconto vira zero e a nota explica.
   */
  // Com o adicional do pedido todo na linha do serviço (2026-12-07), como o backend.
  const lineCents = cartLineCents(items);
  const couponResult = coupon
    ? couponDiscount(
        coupon,
        items.map((item, index) => ({ cents: lineCents[index], eligible: coupon.eligibleProductIds.includes(item.productId) })),
      )
    : null;
  const couponLines = couponResult?.perLine ?? items.map(() => 0);
  const couponTotal = couponResult?.ok ? couponResult.totalCents : 0;
  const couponBlocksCoins = coupon !== null && !coupon.allowCoins;

  /**
   * O teto do desconto é o MENOR entre o saldo e o valor do carrinho.
   *
   * O mesmo teto existe no backend (`maxRedeemableCoins`), e é lá que ele vale:
   * este aqui serve para a tela não oferecer uma opção que seria recusada. Sem
   * o limite do carrinho, um pedido de R$ 10,00 aceitaria 500 coins e o total
   * ficaria negativo.
   */
  // Teto das coins = o que sobra DEPOIS do cupom; cupom que não aceita coins zera.
  // O saldo conta as coins presas numa compra em aberto (2026-12-13): fechar
  // este carrinho cancela a anterior ANTES do resgate, e elas voltam a valer.
  const maxCoins = loyalty && !couponBlocksCoins
    ? Math.min(loyalty.coins + (loyalty.heldCoins ?? 0), Math.floor((subtotal - couponTotal) / coinCents))
    : 0;
  const coins = useCoins ? maxCoins : 0;
  const discount = coins * coinCents;
  const total = Math.max(subtotal - couponTotal - discount, 0);
  // Pedido sem custo (cupom ou coins cobrindo tudo, 2026-12-09, pedido do
  // usuário): não passa pelo gateway. O backend já cria a cobrança PAGA e o
  // pedido APROVADO; aqui some a escolha de pagamento e os dados do cartão.
  const freeOrder = items.length > 0 && total === 0;

  /**
   * Brinde por jogo (2026-10-12) sobre o que cada jogo PAGA: as coins
   * repartidas linha a linha pela MESMA divisão do backend (`allocateCoins`,
   * arquivo espelhado), na ordem do carrinho — que é a ordem em que as linhas
   * vão para o pedido.
   */
  const lineShares = allocateCoins(
    lineCents.map((cents, index) => cents - couponLines[index]),
    coins,
    coinCents,
  );
  // O que cada linha abate da base das RECOMPENSAS (brinde e cashback): coins
  // sempre; o cupom só se o admin marcou "recompensas sobre o valor com cupom".
  const rewardsCut = coupon?.rewardsOnDiscounted ?? true;
  const rewardShares = lineShares.map((share, index) => ({
    cents: share.cents + (rewardsCut ? couponLines[index] : 0),
  }));
  const giftList = cartGifts(items, gifts, rewardShares.map((share) => share.cents));
  // Taxa do crédito POR CIMA do total (2026-10-27). Prévia: o backend cobra o
  // mesmo `cardFeeCents` sobre o valor que ELE calculou. Fora do cashback e do
  // brinde — não é preço de produto.
  const fee = method === "credit" ? cardFeeCents(total) : 0;
  const charge = total + fee;

  /**
   * O pedido em texto para o WhatsApp (copiar e "FALE COM UM ESPECIALISTA").
   * SEM as Lets Coins (2026-11-23, pedido do usuário): o desconto delas é só de
   * quem compra pelo site, então o total e a taxa do cartão saem sem ele.
   */
  function whatsappOrder() {
    const withoutCoins = Math.max(subtotal - couponTotal, 0);
    const feeWithoutCoins = method === "credit" ? cardFeeCents(withoutCoins) : 0;
    return orderText({
      items,
      gameNames,
      customerName,
      coupon: coupon && couponTotal > 0 ? { code: coupon.code, cents: couponTotal } : null,
      feeCents: feeWithoutCoins,
      totalCents: withoutCoins + feeWithoutCoins,
      method,
      installments: effectiveInstallments,
      notes: String(new FormData(formRef.current ?? undefined).get("notes") ?? ""),
    });
  }
  // O total muda com as coins; a parcela escolhida antes pode ter ficado
  // abaixo do mínimo. Mesma regra do backend (`maxInstallmentsFor`, sobre o
  // valor com a taxa).
  const effectiveInstallments = Math.min(installments, maxInstallmentsFor(charge, installmentLimit, minInstallmentCents));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || items.length === 0) return;

    const data = new FormData(event.currentTarget);
    const read = (name: string) => String(data.get(name) ?? "");

    const schema = freeOrder || method === "pix" ? pixSchema : usingSavedCard ? savedCardSchema : cardSchema;
    const parsed = schema.safeParse({
      holder: read("holder"),
      number: read("number"),
      expiry: read("expiry"),
      cvv: read("cvv"),
      installments: read("installments") || "1",
      coins: String(coins),
      notes: read("notes"),
    });

    // CPF e endereço de cobrança (2026-12-13): só no cartão DIGITADO, que é o
    // que passa pela verificação do banco.
    const needsBilling = !freeOrder && method !== "pix" && !usingSavedCard;
    const billingParsed = needsBilling
      ? billingSchema.safeParse({
          cpf: read("cpf"),
          zipCode: read("zipCode"),
          street: read("street"),
          streetNumber: read("streetNumber"),
          district: read("district"),
          city: read("city"),
          state: read("state"),
        })
      : null;

    if (!parsed.success || (billingParsed && !billingParsed.success)) {
      const next: FieldErrors = {};
      const all = {
        ...(parsed.success ? {} : parsed.error.flatten().fieldErrors),
        ...(billingParsed && !billingParsed.success ? billingParsed.error.flatten().fieldErrors : {}),
      };
      for (const [key, messages] of Object.entries(all)) {
        const first = (messages as string[] | undefined)?.[0];
        if (first) next[key] = first;
      }
      setFieldErrors(next);
      setFormError(null);
      return;
    }
    const billing: Billing | undefined = billingParsed?.success ? billingParsed.data : undefined;

    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    // O painel mudou algum item (2026-12-22): o carrinho já foi atualizado e o
    // total na tela é outro. Para aqui para a pessoa conferir — nunca cobrar um
    // valor que ela não viu.
    if ((await refreshCart()).length > 0) {
      setIsSubmitting(false);
      setFormError("Atualizamos seu carrinho com os preços de agora. Confira o total e clique em pagar de novo.");
      return;
    }

    // Só id e quantidade: nome, arte, servidor e PREÇO são lidos do catálogo
    // no backend (ver `actions.ts`). O que o carrinho guarda no `localStorage`
    // serve para desenhar a tela — nada dali vira valor de pedido.
    // Serviço leva a ESCOLHA (o backend refaz o `quote` com ela) e as
    // unidades da linha — mais de 1 só vale no preço fixo (2026-11-11), e quem
    // confere é o backend.
    // `lineId` (2026-12-21): paga, a linha sai do carrinho da conta em todos
    // os aparelhos.
    const lines: CheckoutLine[] = items.map((item) =>
      item.selection
        ? { productId: item.productId, units: item.quantity, selection: item.selection, lineId: item.id }
        : { productId: item.productId, units: item.quantity, lineId: item.id },
    );

    /**
     * As coins vão JUNTO com o carrinho.
     *
     * Até 2026-09-10 não iam: a tela calculava o desconto, mostrava o total
     * reduzido e mandava só os itens. O pedido nascia com o valor cheio e
     * nenhuma coin era debitada — a pessoa via R$ 20 a menos e pagava R$ 20 a
     * mais. Não dava prejuízo só porque nenhum saldo era creditado ainda.
     */
    const coinsToUse = coins;
    // A escolha entra na assinatura: mudar "1 → 50" para "1 → 90" é OUTRO
    // pedido e não pode reaproveitar o pagamento pendente do anterior.
    const signature = cartSignature(
      lines.map((line) => ({
        productId: line.selection
          ? `${line.productId}#${hashString(selectionKey(line.selection))}`
          : line.productId,
        units: line.units,
      })),
      coinsToUse,
      // O subtotal entra (2026-12-22): item com preço novo é OUTRO pagamento; sem
      // isto a segunda tentativa cobrava o valor antigo.
    ) + `#total:${subtotal}` + (coupon && couponTotal > 0 ? `#cupom:${coupon.code}` : "");

    // Tentativa anterior recusada, mesmo carrinho: cobra o MESMO pagamento.
    let pending = readPendingPayment(signature);
    if (!pending) {
      // Exceção (rede, deploy novo) cai no mesmo "error" de uma recusa comum:
      // sem isto o botão ficava em "enviando" para sempre, porque o
      // `setIsSubmitting(false)` abaixo nunca rodava.
      const created = await runAction(() => checkoutAction(lines, coinsToUse, [], coupon && couponTotal > 0 ? coupon.code : "", parsed.data.notes), {
        ok: false,
        reason: "error",
      });
      if (!created.ok) {
        setIsSubmitting(false);
        handleCheckoutError(created.reason, created.message);
        return;
      }
      // Carrinho coberto inteiro por coins ou cupom: nada a cobrar, nada de gateway.
      if (created.payment.status === "PAID") {
        goToPayment(created.payment.id, true);
        return;
      }
      pending = { ...created.payment, signature };
      savePendingPayment(pending);
    }

    // A tela achou que era sem custo e o backend (quem decide) cobrou algo — o
    // cupom pode ter esgotado no caminho. Sem dados de pagamento na tela: para
    // e mostra a forma de pagamento de novo, sem chamar o gateway.
    if (freeOrder) {
      setIsSubmitting(false);
      setFormError("O valor do pedido mudou. Confira o total e escolha a forma de pagamento.");
      return;
    }

    const card =
      method === "pix"
        ? null
        : {
            holder: read("holder").trim(),
            number: read("number").replace(/\D/g, ""),
            expiry: read("expiry").trim(),
            cvv: read("cvv").replace(/\D/g, ""),
          };

    // 3DS no crédito (2026-11-27, pedido do usuário): o banco confirma a compra
    // (às vezes com SMS/app) e a venda vai AUTENTICADA — o risco de chargeback
    // por fraude passa ao emissor. Só cartão DIGITADO: o salvo não tem número
    // no navegador para o MPI.
    //
    // Desde 2026-12-09 (pedido do usuário) NÃO há crédito sem 3DS: sem CAVV o
    // pedido vai com o motivo (`threeDsSkip`) e o BACKEND recusa antes da Cielo,
    // com a mensagem de tela e o motivo no log.
    let threeDs: ThreeDsPayload | undefined;
    // Por que seguiu sem 3DS, para o log do backend (2026-12-09: venda real
    // aprovada "sem 3DS" e nada dizia o motivo).
    let threeDsSkip: ThreeDsSkipReason | undefined;
    let threeDsDetail: string | undefined;
    if (method !== "pix" && !usingSavedCard) {
      try {
        const auth = await authenticateCredit({
          paymentId: pending.id,
          // Tem que ser o MESMO valor que a Cielo vai cobrar (pedidos + taxa),
          // senão o CAVV não vale para a autorização.
          amountCents: pending.amountCents + cardFeeCents(pending.amountCents),
          card: card!,
          installments: effectiveInstallments,
          billing,
        });
        if (auth.cavv) threeDs = auth;
        else threeDsSkip = auth.eci ? "unenrolled" : "no_cavv";
      } catch (error) {
        if (error instanceof ThreeDsError && error.code === "FAILURE") {
          const closed = error.detail?.startsWith(CHALLENGE_CLOSED_DETAIL) ?? false;
          reportCheckoutEvent(
            pending.id,
            closed ? "3ds_challenge_closed" : "3ds_failure",
            // A etapa já diz "janela fechou": vai só o tempo ("aberta por 42 s").
            closed ? error.detail!.slice(CHALLENGE_CLOSED_DETAIL.length).replace(/[()]/g, "").trim() : error.detail,
          );
          setIsSubmitting(false);
          setFormError(error.message);
          return;
        }
        // Token do 3DS que o script guardou venceu (2026-12-13): só uma página
        // nova carrega o script com outro. O cartão digitado não é guardado.
        if (error instanceof ThreeDsError && error.code === "EXPIRED") {
          reportCheckoutEvent(pending.id, "3ds_expired", error.detail);
          setFormError(error.message);
          window.setTimeout(() => window.location.reload(), 2500);
          return;
        }
        threeDsSkip = error instanceof ThreeDsError ? SKIP_REASON[error.code] : "sdk_error";
        threeDsDetail = (error instanceof ThreeDsError ? error.detail : String((error as Error)?.message ?? error))
          ?.replace(/\d{6,}/g, "#")
          .slice(0, 200);
      }
    }

    // Silent Order Post (2026-11-27): com o módulo ligado no servidor, o cartão
    // vai daqui DIRETO à Braspag e o backend recebe só o token — o número nunca
    // passa pelo nosso servidor. Desligado, segue como antes. Ligado e com
    // falha, a compra PARA: cair no envio do número desfaria a proteção.
    let sop: SopCardPayload | undefined;
    if (method !== "pix" && !usingSavedCard) {
      const access = await fetchSopToken(pending.id);
      if (access.status === "error") {
        reportCheckoutEvent(pending.id, "sop_token");
        setIsSubmitting(false);
        setFormError("Não conseguimos preparar o pagamento no cartão. Tente de novo em instantes ou pague com PIX.");
        return;
      }
      if (access.status === "ok") {
        try {
          const tokens = await tokenizeCardWithRetry({
            access,
            renew: async () => {
              const again = await fetchSopToken(pending.id);
              return again.status === "ok" ? again : null;
            },
            card: card!,
            // "Salvar cartão": a Braspag devolve o token PERMANENTE.
            tokenize: saveCard,
          });
          sop = {
            ...tokens,
            // O token permanente pede o CVV a cada compra (como o cartão salvo).
            ...(tokens.cardToken ? { cvv: card!.cvv } : {}),
            bin: card!.number.slice(0, 6),
            last4: card!.number.slice(-4),
            holder: card!.holder,
            expiry: card!.expiry,
          };
        } catch (error) {
          // Com o motivo da Braspag (2026-12-13): só a mensagem não dizia o porquê.
          // Com o resultado do 3DS (2026-12-15): falha do script dele segue até
          // aqui, e o log só mostrava o SOP — parecia que o banco tinha aprovado.
          const bank = threeDs ? `3DS ok eci ${threeDs.eci}` : `3DS ${threeDsSkip ?? "-"}${threeDsDetail ? ` ${threeDsDetail.slice(0, 80)}` : ""}`;
          const reason =
            error instanceof SopError && error.detail ? error.detail : error instanceof Error ? error.message : String(error);
          reportCheckoutEvent(pending.id, "sop_tokenize", `${bank}; ${reason}`);
          setIsSubmitting(false);
          setFormError(
            error instanceof SopError ? error.message : "Não conseguimos validar o cartão. Tente de novo ou pague com PIX.",
          );
          return;
        }
      }
    }

    let result: PaymentCallResult;
    try {
      result =
        method === "pix"
          ? await payPayment(pending.id, { method: "PIX" })
          : usingSavedCard
            ? await payPayment(pending.id, {
                method: "CREDIT_CARD",
                // Só o id e o CVV: o token da Cielo nunca chega ao navegador.
                savedCard: { id: cardChoice, cvv: read("cvv").replace(/\D/g, "") },
                installments: effectiveInstallments,
              })
            : sop
              ? await payPayment(pending.id, {
                  method: "CREDIT_CARD",
                  sop,
                  installments: effectiveInstallments,
                  saveCard,
                  ...(threeDs ? { threeDs } : {}),
                  ...(threeDsSkip ? { threeDsSkip } : {}),
                  ...(threeDsDetail ? { threeDsDetail } : {}),
                })
              : await payPayment(pending.id, {
                  method: "CREDIT_CARD",
                  card: card!,
                  installments: effectiveInstallments,
                  saveCard,
                  ...(threeDs ? { threeDs } : {}),
                  ...(threeDsSkip ? { threeDsSkip } : {}),
                  ...(threeDsDetail ? { threeDsDetail } : {}),
                });
    } catch (error) {
      if (method !== "pix") reportCheckoutEvent(pending.id, "pay_network", error instanceof Error ? error.message : undefined);
      setIsSubmitting(false);
      setFormError("Não conseguimos processar o pagamento. Tente de novo em instantes.");
      return;
    }

    if (!result.ok) {
      // Recusa ANTES do serviço (validação 400, teto 429, 5xx) não deixa linha
      // no log do servidor; as recusas do serviço (402/422) já deixam.
      if (method !== "pix" && (result.status === 400 || result.status === 429 || result.status >= 500)) {
        reportCheckoutEvent(pending.id, "pay_rejected", `HTTP ${result.status}: ${result.message}`);
      }
      setIsSubmitting(false);
      if (result.status === 401) {
        router.push(CHECKOUT_LOGIN_HREF);
        return;
      }
      // Prazo acabou ou os pedidos mudaram: a próxima tentativa cria outro.
      if (result.status === 409) clearPendingPayment();
      setFormError(result.message);
      return;
    }

    const payment = result.payment;
    if (payment.status === "PAID" || payment.pix || payment.processing) {
      goToPayment(payment.id, payment.status === "PAID", pending.expiresAt);
      return;
    }

    setIsSubmitting(false);
    setFormError(payment.lastError ?? "Pagamento não aprovado. Tente outra forma de pagamento.");
  }

  async function applyCoupon() {
    const code = couponInput.trim();
    if (code === "" || couponBusy) return;
    setCouponBusy(true);
    setCouponNote(null);
    const lines: CheckoutLine[] = items.map((item) =>
      item.selection
        ? { productId: item.productId, units: item.quantity, selection: item.selection }
        : { productId: item.productId, units: item.quantity },
    );
    const result = await runAction(() => previewCouponAction(code, lines), {
      ok: false,
      reason: "error",
      message: "Não foi possível validar o cupom agora. Tente de novo.",
    });
    setCouponBusy(false);
    if (!result.ok) {
      setCouponNote(
        result.reason === "unauthenticated" ? "Entre na sua conta para usar um cupom." : (result.message ?? "Cupom inválido ou expirado."),
      );
      return;
    }
    setCoupon(result.coupon);
    setCouponInput("");
    // Cupom que não aceita coins zera `maxCoins`; tirar o cupom devolve.
  }

  function removeCoupon() {
    setCoupon(null);
    setCouponNote(null);
  }

  /**
   * Pago na hora → o carrinho esvazia. PIX gerado ou banco analisando
   * (2026-12-13, pedido do usuário) → o carrinho FICA até o pagamento ser
   * confirmado: quem abre o PIX e volta para pôr mais um item não perde o que
   * tinha. O pagamento pendente também fica guardado na aba — voltando sem
   * mudar nada, a próxima tentativa cobra o MESMO pedido. Ao confirmar, só as
   * linhas deste pagamento saem (`openPayments.ts`).
   */
  function goToPayment(id: string, paid: boolean, expiresAt?: string) {
    if (paid) {
      clear();
      clearPendingPayment();
      forgetOpenPayment(id);
    } else {
      rememberOpenPayment({
        id,
        expiresAt: expiresAt ?? new Date(Date.now() + 30 * 60_000).toISOString(),
        lines: items.map((item) => ({ id: item.id, quantity: item.quantity })),
      });
    }
    router.push(`/pagamento/${encodeURIComponent(id)}`);
  }

  function handleCheckoutError(reason: Extract<CheckoutResult, { ok: false }>["reason"], message?: string) {
    if (reason === "unauthenticated") {
      router.push(CHECKOUT_LOGIN_HREF);
      return;
    }
    if (reason === "coupon") {
      // O cupom deixou de valer entre a prévia e o envio (esgotou, venceu):
      // sai da conta e a pessoa decide se paga sem ele.
      setCoupon(null);
      setCouponNote(message ?? "Este cupom não vale mais.");
      setFormError(`${message ?? "O cupom não vale mais."} O total foi atualizado sem ele.`);
      return;
    }
    if (reason === "minimum") {
      setFormError(message ?? "Algum item está abaixo da quantidade mínima. Ajuste o carrinho.");
      return;
    }
    if (reason === "coins") {
      // O saldo mudou entre a tela e o envio (outra aba, outro aparelho). Com
      // "usar tudo", basta reler o saldo: o `refresh` traz o `loyalty` novo
      // do servidor e o desconto se ajusta sem a pessoa escolher de novo.
      router.refresh();
      setFormError(
        "Seu saldo de Lets Coins mudou. Atualizamos o desconto, confira o total e reenvie.",
      );
      return;
    }

    setFormError(
      reason === "invalid"
        ? "Algum item do carrinho não está mais disponível. Revise o carrinho."
        : "Não conseguimos criar seu pedido agora. Tente novamente em instantes.",
    );
  }

  return (
    <div className="flex flex-col lg:min-h-[1080px] lg:flex-row">
      {/* Celular (2026-10-09): colunas empilhadas, o resumo do pedido primeiro
          (`mobileFirst`) e o formulário depois — vê o que paga, e paga. */}
      {/* Coluna do formulário: 476px centrados na faixa da esquerda, como no
          arquivo (302 de margem dos dois lados dentro dos 1079). */}
      <div className="flex flex-1 justify-center px-[16px] pt-[28px] pb-[40px] lg:px-[50px] lg:pt-[97px] lg:pb-[60px]">
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="w-full max-w-[476px]">
          {/* Voltar SIMPLES (2026-11-18, pedido do usuário): para o jogo do
              último item do carrinho — de onde a pessoa veio —, ou a home. */}
          <Link
            href={continueShoppingHref(items)}
            className="mb-[18px] inline-flex items-center gap-[8px] rounded-full font-poppins text-[14px] font-semibold text-white/70 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="size-[16px]" fill="none" stroke="currentColor" strokeWidth={2.4}>
              <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Continuar comprando
          </Link>
          <h1 className="font-poppins text-[22px] leading-[28px] font-semibold tracking-[-0.44px] text-white">
            Pagamento
          </h1>
          <div aria-hidden className="mt-[15px] h-px w-full bg-white/25" />

          {freeOrder ? (
            <p
              role="status"
              className="mt-[23px] rounded-2xl border border-[#32bcad]/40 bg-[#32bcad]/10 px-4 py-3 font-helvetica text-[14px] leading-[20px] text-white"
            >
              <strong className="font-bold">Pedido sem custo.</strong> Nada a pagar: o pedido é confirmado na hora, sem
              PIX nem cartão.
            </p>
          ) : (
            <>
          {/* PIX primeiro (2026-10-27), cada forma com o selo do custo: "sem
              taxa" em verde no PIX e o percentual discreto no crédito. */}
          <fieldset className="mt-[23px] flex flex-wrap gap-x-[28px] gap-y-[14px]">
            <legend className="sr-only">Forma de pagamento</legend>
            <MethodRadio
              label="PIX"
              value="pix"
              current={method}
              onSelect={setMethod}
              tag={<FeeTag tone="free">SEM TAXA</FeeTag>}
            />
            <MethodRadio
              label="CARTÃO DE CRÉDITO"
              value="credit"
              current={method}
              onSelect={setMethod}
              disabled={!CREDIT_CARD_ENABLED}
              tag={
                CREDIT_CARD_ENABLED ? (
                  <FeeTag tone="fee">+{CREDIT_CARD_FEE_BPS / 100}%</FeeTag>
                ) : (
                  <FeeTag tone="soon">EM BREVE</FeeTag>
                )
              }
            />
          </fieldset>
            </>
          )}

          {!freeOrder && method !== "pix" ? (
            <div className="mt-[28px] flex flex-col gap-[25px]">
              {cards.length > 0 ? (
                <SavedCardPicker cards={cards} value={cardChoice} onChange={setCardChoice} onRemoved={forgetCard} />
              ) : null}

              {usingSavedCard ? (
                // Cartão salvo: só o CVV (a Cielo exige a cada compra).
                <div className="lg:w-[225px]">
                  <TextField
                    name="cvv"
                    label="Código do cartão (CVV) *"
                    type="text"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    maxLength={4}
                    placeholder="CVV"
                    error={fieldErrors.cvv}
                  />
                </div>
              ) : (
                <>
                <TextField
                  name="holder"
                  label="Nome do titular do cartão *"
                  type="text"
                  autoComplete="cc-name"
                  placeholder="Nome"
                  error={fieldErrors.holder}
                />
                <TextField
                  name="number"
                  label="Número do cartão *"
                  type="text"
                  // Espaços a cada 4 dígitos (2026-12-13); teclado e tamanho vêm da máscara.
                  mask="cardNumber"
                  autoComplete="cc-number"
                  placeholder="0000 0000 0000 0000"
                  error={fieldErrors.number}
                />
                <div className="grid grid-cols-2 gap-x-[16px] lg:grid-cols-[225px_225px] lg:gap-x-[26px]">
                  <TextField
                    name="expiry"
                    label="Validade (MM/AA) *"
                    type="text"
                    // A "/" entra sozinha (2026-10-28); teclado e tamanho vêm da máscara.
                    mask="cardExpiry"
                    autoComplete="cc-exp"
                    placeholder="MM/AA"
                    error={fieldErrors.expiry}
                  />
                  <TextField
                    name="cvv"
                    label="Código do cartão *"
                    type="text"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    maxLength={4}
                    placeholder="CVV"
                    error={fieldErrors.cvv}
                  />
                </div>
                  <BillingFields errors={fieldErrors} />
                  {SAVED_CARDS_ENABLED ? <SaveCardCheckbox checked={saveCard} onChange={setSaveCard} /> : null}
                </>
              )}
              <SelectField
                name="installments"
                label="Número de parcelas"
                placeholder="Escolha as parcelas"
                value={String(effectiveInstallments)}
                onValueChange={(value) => setInstallments(Number(value))}
                options={installmentOptions(charge, installmentLimit, minInstallmentCents)}
              />
              <p className="-mt-[12px] font-helvetica text-[13px] leading-[18px] text-brand-placeholder">
                Taxa de {CREDIT_CARD_FEE_BPS / 100}% no cartão de crédito ({formatCents(fee)}). No PIX não há taxa.
              </p>
            </div>
          ) : freeOrder ? null : (
            <p className="mt-[28px] rounded-[15px] border border-white/10 bg-[image:var(--brand-surface-fill)] px-[25px] py-[20px] font-helvetica text-[16px] leading-[24px] text-brand-fg-muted">
              Ao confirmar, geramos o QR Code do PIX. Você tem 30 minutos para
              pagar, e a aprovação é automática.
            </p>
          )}

          <div className="mt-[25px] flex flex-col gap-[25px]">
            <SelectField
              // Sem `name` de propósito: o valor vem do estado (`coins`), e o
              // `<select>` escondido que o Radix cria com `name` disparava uma
              // troca falsa quando o carrinho hidratava, desmarcando o "Sim".
              // "Lets Coins" com maiúsculas, como no resto do site, e a moeda
              // DENTRO do campo (2026-11-02, pedido do usuário; em 2026-10-28
              // ela ficava ao lado do rótulo).
              label="Usar Lets Coins"
              leadingIcon={LETS_COIN_ICON}
              placeholder="Não"
              value={useCoins && maxCoins > 0 ? "sim" : "nao"}
              disabled={maxCoins === 0}
              onValueChange={(value) => {
                if (value === "sim" || value === "nao") setUseCoins(value === "sim");
              }}
              options={coinOptions(maxCoins, coinCents)}
            />

            <TextField
              name="notes"
              label="Informações adicionais"
              type="text"
              maxLength={500}
              placeholder="Adicionar informações"
              error={fieldErrors.notes}
            />
          </div>

          <div aria-hidden className="mt-[25px] h-px w-full bg-white/25" />

          {formError ? (
            <p
              role="alert"
              className="mt-[25px] rounded-2xl border border-red-9/40 bg-red-9/10 px-4 py-3 text-center font-helvetica text-[14px] text-red-9"
            >
              {formError}
            </p>
          ) : null}

          {hydrated && missingForMinimum > 0 ? (
            <p
              role="status"
              className="mt-[25px] rounded-2xl border border-brand-orange/40 bg-brand-orange/10 px-4 py-3 text-center font-helvetica text-[14px] text-white"
            >
              A compra mínima é de <strong className="font-bold">{formatCents(minOrderCents)}</strong>. Faltam{" "}
              {formatCents(missingForMinimum)} em itens.
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isSubmitting || !hydrated || items.length === 0 || missingForMinimum > 0}
            className="mt-[26px] flex h-[50px] w-full items-center justify-center rounded-full border border-[var(--brand-stroke-soft)] bg-[image:var(--brand-orange-gradient)] font-poppins text-[16px] font-bold tracking-[0.16px] text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "PROCESSANDO..." : freeOrder ? "CONFIRMAR PEDIDO" : `PAGAR ${formatCents(charge)}`}
          </button>

          {whatsappHref ? (
            <>
              <p className="mt-[15px] text-center font-helvetica text-[14px] leading-[16px] tracking-[0.14px] text-brand-placeholder">
                <strong className="font-bold text-white">
                  É novo por aqui?
                </strong>{" "}
                Se preferir pode fechar o pedido pelo nosso{" "}
                <strong className="font-bold text-white">WhatsApp</strong>
              </p>

              <a
                href={whatsappHref}
                // A primeira mensagem já vai com o pedido (2026-11-23, pedido do
                // usuário). Montada NO CLIQUE: sai com o que está na tela agora,
                // inclusive o campo de informações adicionais.
                onClick={(event) => {
                  if (!hydrated || items.length === 0) return;
                  event.currentTarget.href = whatsappWithText(whatsappHref, whatsappOrder());
                }}
                // Sai do site: nova aba, e sem `window.opener` para a página de fora.
                target="_blank"
                rel="noopener noreferrer"
                className="brand-ring mt-[22px] flex h-[50px] w-full items-center justify-center gap-[12px] rounded-full bg-[image:var(--brand-surface-fill)] font-poppins text-[16px] font-bold tracking-[0.16px] text-white transition-opacity hover:opacity-90"
              >
                <Image
                  src="/icons/social/whatsapp.svg"
                  alt=""
                  width={21}
                  height={21}
                  aria-hidden
                  className="size-[21px]"
                />
                FALE COM UM ESPECIALISTA
              </a>

              {/* O pedido inteiro em texto, para colar no WhatsApp (2026-11-22). */}
              <CopyOrderButton disabled={!hydrated || items.length === 0} getText={whatsappOrder} />
            </>
          ) : null}
        </form>
      </div>

      {/* Painel do pedido: 841px fixos, encostado na direita. Desde 2026-10-12
          no MESMO estilo da gaveta do carrinho (pedido do usuário): linhas
          compactas editáveis, cupom enxuto, cashback e brinde em cartão, e os
          totais no fim. */}
      <CheckoutSidePanel mobileFirst>
        <PanelReferencesRow referencesHref={referencesHref} />

        <h2 className="mt-[34px] flex items-baseline gap-[10px] font-poppins text-[20px] font-semibold tracking-[-0.4px] text-white">
          Resumo do pedido
          {hydrated && items.length > 0 ? (
            <span className="font-helvetica text-[14px] font-normal tracking-normal text-brand-fg-muted">
              {itemCount(items).toLocaleString("pt-BR")} {itemCount(items) === 1 ? "item" : "itens"}
            </span>
          ) : null}
        </h2>

        <CartChangesNotice className="mt-[14px]" />

        {hydrated && items.length === 0 ? (
          <p className="mt-[14px] rounded-[16px] border border-white/10 px-[18px] py-[28px] text-center font-helvetica text-[15px] text-brand-fg-muted">
            Seu carrinho está vazio.
          </p>
        ) : (
          <ul className="mt-[10px] border-y border-white/10">
            {items.map((item) => (
              <CartRow key={cartRowKey(item)} item={item} />
            ))}
          </ul>
        )}

        {/* Cupom (2026-10-12): aplicado vira uma linha com o código e "Remover". */}
        {coupon ? (
          <div className="mt-[18px] flex items-center justify-between gap-[12px] rounded-full border border-[#22c55e]/40 bg-[#22c55e]/[0.06] py-[8px] pr-[8px] pl-[20px]">
            <p className="min-w-0 truncate font-poppins text-[14px] text-white">
              Cupom <strong className="font-bold">{coupon.code}</strong>
              {couponTotal > 0 ? <span className="text-[#4ade80]"> · − {formatCents(couponTotal)}</span> : null}
            </p>
            <button
              type="button"
              onClick={removeCoupon}
              className="h-[32px] shrink-0 rounded-full px-[14px] font-poppins text-[12px] font-bold text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              Remover
            </button>
          </div>
        ) : (
          <form
            className="mt-[18px] flex gap-[10px]"
            onSubmit={(event) => {
              event.preventDefault();
              void applyCoupon();
            }}
          >
            <input
              type="text"
              value={couponInput}
              onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
              maxLength={40}
              autoComplete="off"
              aria-label="Cupom de desconto"
              placeholder="Cupom de desconto"
              className="h-[44px] min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.03] px-[20px] font-poppins text-[14px] text-white uppercase outline-none placeholder:text-white/50 placeholder:normal-case focus-visible:border-brand-orange"
            />
            <button
              type="submit"
              disabled={couponBusy || couponInput.trim() === "" || items.length === 0}
              className="h-[44px] shrink-0 rounded-full border border-brand-border px-[22px] font-poppins text-[13px] font-bold text-white transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {couponBusy ? "..." : "APLICAR"}
            </button>
          </form>
        )}
        {coupon && couponResult && !couponResult.ok ? (
          <p role="status" className="mt-[8px] font-helvetica text-[13px] text-amber-300">
            {couponResult.reason === "MIN_SUBTOTAL" && coupon.minSubtotalCents !== null
              ? `Este cupom vale a partir de ${formatCents(coupon.minSubtotalCents)} nos itens participantes.`
              : "Este cupom não vale para os itens do carrinho."}
          </p>
        ) : null}
        {couponBlocksCoins && couponTotal > 0 ? (
          <p className="mt-[8px] font-helvetica text-[12px] text-brand-fg-muted">Este cupom não pode ser usado junto com Lets Coins.</p>
        ) : null}
        {couponNote ? (
          <p role="status" className="mt-[8px] font-helvetica text-[13px] text-brand-placeholder">
            {couponNote}
          </p>
        ) : null}

        <CheckoutCashback loyalty={loyalty} items={items} lineShares={rewardShares} className="mt-[18px]" />

        <GiftSummary
          gifts={giftList}
          className="mt-[12px]"
          note={
            discount > 0 || (couponTotal > 0 && rewardsCut)
              ? "Brinde calculado sobre o valor pago em cada servidor (descontos abatem). Entregue no mesmo servidor, junto com o pedido."
              : "Brinde calculado sobre o valor pago em cada servidor. Entregue no mesmo servidor, junto com o pedido."
          }
        />

        {/* Subtotal e desconto só quando HÁ desconto (Lets Coins), como na
            gaveta: sem ele o subtotal repete o total. */}
        <dl className="mt-[18px] flex flex-col gap-[8px] border-t border-white/10 pt-[16px]">
          {discount > 0 || couponTotal > 0 || fee > 0 ? (
            <div className="flex items-baseline justify-between">
              <dt className="font-helvetica text-[14px] text-white/70">Subtotal</dt>
              <dd className="font-poppins text-[14px] font-semibold text-white">{formatCents(subtotal)}</dd>
            </div>
          ) : null}
          {couponTotal > 0 && coupon ? (
            <div className="flex items-baseline justify-between">
              <dt className="font-helvetica text-[14px] text-white/70">Cupom {coupon.code}</dt>
              <dd className="font-poppins text-[14px] font-semibold text-[#22c55e]">− {formatCents(couponTotal)}</dd>
            </div>
          ) : null}
          {discount > 0 ? (
            <div className="flex items-baseline justify-between">
              <dt className="font-helvetica text-[14px] text-white/70">Desconto (Lets Coins)</dt>
              <dd className="font-poppins text-[14px] font-semibold text-[#22c55e]">− {formatCents(discount)}</dd>
            </div>
          ) : null}
          {fee > 0 ? (
            <div className="flex items-baseline justify-between">
              <dt className="font-helvetica text-[14px] text-white/70">Taxa do cartão ({CREDIT_CARD_FEE_BPS / 100}%)</dt>
              <dd className="font-poppins text-[14px] font-semibold text-white">+ {formatCents(fee)}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between">
            <dt className="font-helvetica text-[18px] font-bold text-white">Total</dt>
            <dd className="font-poppins text-[22px] leading-none font-semibold text-white">{formatCents(charge)}</dd>
          </div>
        </dl>
      </CheckoutSidePanel>
    </div>
  );
}

/**
 * Rádio do arquivo (2568:1551/1554): círculo de 27px com o miolo laranja quando
 * escolhido. É um `<input type="radio">` de verdade por baixo — o desenho é
 * customizado, o comportamento (teclado, leitor de tela, agrupamento) não.
 */
/**
 * Cartão de crédito no checkout (2026-11-27, pedido do usuário): "EM BREVE"
 * enquanto a Braspag não libera o crédito na conta de produção (vendas voltam
 * status 0, código 002). Aparece, mas não dá para escolher. Religar = `true`.
 * O backend continua aceitando crédito: isto é só a vitrine.
 * Religado em 2026-12-01 e desligado de novo no mesmo dia: venda real voltou 002.
 * Religado de novo em 2026-12-08 a pedido do usuário e desligado no mesmo dia
 * (pedido do usuário), enquanto o 3DS é configurado. Religar = `true`.
 * Religado em 2026-12-09 a pedido do usuário, com as credenciais do 3DS no
 * servidor. Desligar = `false`.
 */
const CREDIT_CARD_ENABLED = true;

/** Cartão salvo fora enquanto o crédito exige 3DS (2026-12-09). */
const SAVED_CARDS_ENABLED = false;

/** Erro da verificação → motivo no log do backend (FAILURE para a compra antes). */
const SKIP_REASON: Record<ThreeDsErrorCode, ThreeDsSkipReason> = {
  FAILURE: "sdk_error",
  DISABLED: "disabled",
  UNSUPPORTED_BRAND: "unsupported_brand",
  TOKEN_ERROR: "token_error",
  SDK_ERROR: "sdk_error",
  EXPIRED: "token_error",
};

function MethodRadio({
  label,
  value,
  current,
  onSelect,
  tag,
  disabled = false,
}: {
  label: string;
  value: Method;
  current: Method;
  onSelect: (value: Method) => void;
  /** Selo do custo ao lado do nome ("SEM TAXA", "+5%") ou "EM BREVE". */
  tag?: ReactNode;
  /** Forma que aparece mas não pode ser escolhida (crédito "em breve"). */
  disabled?: boolean;
}) {
  const checked = current === value;
  return (
    <label
      className={`flex items-center gap-[13px] ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
      aria-disabled={disabled || undefined}
    >
      <input
        type="radio"
        name="method"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onSelect(value)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`flex size-[27px] items-center justify-center rounded-full border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-orange peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-brand-bg ${
          checked ? "border-brand-orange" : "border-white/40"
        }`}
      >
        {checked ? (
          <span className="size-[13px] rounded-full bg-[image:var(--brand-orange-gradient)]" />
        ) : null}
      </span>
      <span className="font-poppins text-[15px] leading-[19px] font-bold tracking-[0.15px] text-white">
        {label}
      </span>
      {tag}
    </label>
  );
}

/**
 * Selo mínimo do custo de cada forma (2026-10-27): pílula fina, sem ícone. O
 * verde só no "sem taxa" — é a vantagem que se quer mostrar; a taxa do crédito
 * fica neutra, informada sem alarde.
 */
function FeeTag({ tone, children }: { tone: "free" | "fee" | "soon"; children: ReactNode }) {
  return (
    <span
      className={`rounded-full border px-[8px] py-[2px] font-poppins text-[11px] leading-[14px] font-semibold tracking-[0.3px] ${
        tone === "free"
          ? "border-[#22c55e]/40 bg-[#22c55e]/10 text-[#4ade80]"
          : tone === "soon"
            ? "border-brand-orange/50 text-brand-orange"
            : "border-white/15 text-white/60"
      }`}
    >
      {children}
    </span>
  );
}

/**
 * Cashback da compra no checkout — o MESMO cartão da gaveta (2026-10-12).
 *
 * Sobre o valor PAGO de cada linha (cheio − as Lets Coins que ela carregou,
 * `lineShares`), que é a base do backend (`cashbackCoinsFor`, por pedido). O
 * nível vem pronto do `GET /me/loyalty`; sem sessão, o primeiro nível e o
 * convite para entrar.
 */
function CheckoutCashback({
  loyalty,
  items,
  lineShares,
  className,
}: {
  loyalty: LoyaltySummary | null;
  items: PricedLine[];
  lineShares: { cents: number }[];
  className?: string;
}) {
  const tierKey = loyalty?.tier ?? "BRONZE";
  const bps = loyalty?.cashbackBps ?? 100;
  const fullLines = cartLineCents(items);
  const paidLines = items.map((_item, index) => ({
    unitPriceCents: Math.max(0, fullLines[index] - (lineShares[index]?.cents ?? 0)),
    quantity: 1,
  }));
  const { coins, cents } = estimateCashback(paidLines, bps, loyalty?.coinCents || FALLBACK_COIN_CENTS);
  if (bps <= 0 || cents <= 0) return null;

  return (
    <CashbackSummary
      className={className}
      icon={tierArt(tierKey, loyalty?.tiers.find((tier) => tier.tier === tierKey)?.iconUrl).icon}
      cents={cents}
      coins={coins}
      bps={bps}
      tierName={loyalty?.tierName ?? "Bronze"}
      invite={!loyalty}
      nextTierName={loyalty?.nextTierName}
      missingToNextCents={loyalty?.missingToNextCents}
    />
  );
}

/** "1x de R$ 500,00 (R$ 500,00)" — sem juros, que é o que o arquivo mostra. */
function installmentOptions(totalCents: number, limit: number, minCents: number) {
  return Array.from({ length: maxInstallmentsFor(totalCents, limit, minCents) }, (_, index) => {
    const times = index + 1;
    return {
      value: String(times),
      label: `${times}x de ${formatCents(Math.round(totalCents / times))} (${formatCents(totalCents)})`,
    };
  });
}

/**
 * Opções de Lets Coins: só SIM ou NÃO (2026-10-27, pedido do usuário; antes
 * eram frações de 25/50/75/100%). Sim usa o máximo utilizável, o menor entre o
 * saldo e o valor do carrinho, e o rótulo diz quanto é.
 */
function coinOptions(maxCoins: number, coinCents: number) {
  if (maxCoins === 0) return [{ value: "nao", label: "Nenhuma Lets Coin disponível" }];
  return [
    {
      value: "sim",
      label: `Sim (${maxCoins.toLocaleString("pt-BR")} Lets Coins · ${formatCents(maxCoins * coinCents)})`,
    },
    { value: "nao", label: "Não" },
  ];
}

/** "Continuar comprando": o jogo do último item adicionado; sem itens, a home. */
export function continueShoppingHref(items: readonly { gameSlug?: string }[]): string {
  const slug = items.at(-1)?.gameSlug;
  return slug ? gameHref(slug) : "/";
}
