import { fetchWithSession } from "@/lib/browserSession";
import type { PaymentMethod, PaymentView } from "./types";

/**
 * Chamadas de pagamento feitas PELO NAVEGADOR direto à API (2026-09-24).
 *
 * ── Por que não um server action, como o fechamento do carrinho ──────────
 * O corpo do pagamento com cartão leva número e código de segurança. Passar
 * pelo servidor do Next seria mais um processo com o cartão na memória, mais um
 * lugar que pode logá-lo, e nenhum ganho: quem decide o valor é o backend, a
 * partir do `Payment` que ele mesmo criou. O navegador manda só O COMO pagar,
 * nunca o QUANTO. O cookie de sessão viaja com `credentials: "include"`, como
 * no chat.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

const HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  "x-pt-surface": "client",
};

export type PayRequest =
  | { method: Extract<PaymentMethod, "PIX"> }
  | ({
      method: Extract<PaymentMethod, "CREDIT_CARD">;
      installments: number;
    } & (
      /**
       * Cartão digitado; `saveCard` = a caixa "salvar" marcada (2026-11-02);
       * `threeDs` = o que a verificação do banco devolveu (2026-11-27).
       */
      | { card: CardPayload; saveCard?: boolean; threeDs?: ThreeDsPayload; threeDsSkip?: ThreeDsSkipReason; threeDsDetail?: string }
      /**
       * Cartão tokenizado no navegador pelo Silent Order Post (2026-11-27): o
       * número foi direto à Braspag; aqui só o token e o que pode trafegar.
       */
      | { sop: SopCardPayload; saveCard?: boolean; threeDs?: ThreeDsPayload; threeDsSkip?: ThreeDsSkipReason; threeDsDetail?: string }
      /** Cartão salvo: o `id` da lista e o CVV — o token fica no backend. */
      | { savedCard: { id: string; cvv: string } }
    ))
  | {
      method: Extract<PaymentMethod, "DEBIT_CARD">;
      card: CardPayload;
      threeDs: ThreeDsPayload;
    };

/** Por que o cartão digitado seguiu sem 3DS — só para o log do backend (2026-12-09). */
export type ThreeDsSkipReason = "unenrolled" | "no_cavv" | "disabled" | "unsupported_brand" | "token_error" | "sdk_error";

export type CardPayload = { holder: string; number: string; expiry: string; cvv: string };

/**
 * `paymentToken` (uso único) OU `cardToken` + `cvv` (cartão salvo na hora).
 * `bin` = 6 primeiros dígitos (o backend tira a bandeira); `last4` para a tela.
 */
export type SopCardPayload = {
  paymentToken?: string;
  cardToken?: string;
  cvv?: string;
  bin: string;
  last4: string;
  holder: string;
  expiry: string;
};

export type ThreeDsPayload = {
  cavv?: string;
  eci: string;
  xid?: string;
  version?: string;
  referenceId?: string;
};

/**
 * Onde o pagamento no cartão parou NO NAVEGADOR (2026-12-13) — vai só para o
 * log do servidor, que antes ficava vazio quando o cliente via erro. Nunca
 * derruba a tela: sem resposta, sem exceção. `keepalive` porque às vezes a
 * página recarrega logo em seguida.
 */
export type CheckoutEventStage =
  | "3ds_challenge_closed"
  | "3ds_failure"
  | "3ds_expired"
  | "3ds_error"
  | "sop_token"
  | "sop_tokenize"
  | "pay_network"
  | "pay_rejected";

export function reportCheckoutEvent(id: string, stage: CheckoutEventStage, detail?: string): void {
  if (API_URL === "") return;
  const clean = detail?.replace(/\d{6,}/g, "#").slice(0, 300);
  void fetchWithSession(`${API_URL}/payments/${encodeURIComponent(id)}/checkout-event`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify(clean ? { stage, detail: clean } : { stage }),
    keepalive: true,
  }).catch(() => {});
}

export type PaymentCallResult =
  | { ok: true; payment: PaymentView }
  | {
      ok: false;
      status: number;
      /** Texto do backend — já é mensagem de tela (tabela fixa lá). */
      message: string;
    };

const GENERIC = "Não foi possível falar com o servidor. Tente de novo em instantes.";

async function call(path: string, init: RequestInit): Promise<PaymentCallResult> {
  if (API_URL === "") return { ok: false, status: 0, message: GENERIC };

  let response: Response;
  try {
    response = await fetchWithSession(`${API_URL}${path}`, { ...init, headers: HEADERS, cache: "no-store" });
  } catch {
    return { ok: false, status: 0, message: GENERIC };
  }

  let body: { data?: PaymentView; message?: unknown } | null = null;
  try {
    body = await response.json();
  } catch {
    // resposta sem JSON: fica a genérica
  }

  if (response.ok && body?.data) return { ok: true, payment: normalizePayment(body.data) };

  if (response.status === 401) {
    return { ok: false, status: 401, message: "Sua sessão expirou. Entre de novo para pagar." };
  }
  // O backend escreve mensagens de TELA para 4xx de pagamento (tabela fixa por
  // código da Cielo) e para o 503 de operadora fora. Texto, nunca HTML — e com
  // teto, por via das dúvidas. Outros 5xx são erro interno: genérica.
  const readable = response.status < 500 || response.status === 503;
  const message =
    readable && typeof body?.message === "string" && body.message.length < 300
      ? body.message
      : GENERIC;
  return { ok: false, status: response.status, message };
}

/**
 * O interceptor de compressão do backend APAGA campos `null`/vazios da
 * resposta. Os que a tela lê sem checar voltam a um padrão aqui, num lugar só.
 */
export function normalizePayment(raw: PaymentView): PaymentView {
  return {
    ...raw,
    amountCents: raw.amountCents ?? 0,
    attemptsLeft: raw.attemptsLeft ?? 0,
    maxInstallments: raw.maxInstallments ?? 1,
    processing: raw.processing ?? false,
    orders: raw.orders ?? [],
  };
}

export function payPayment(id: string, request: PayRequest) {
  return call(`/payments/${encodeURIComponent(id)}/pay`, {
    method: "POST",
    body: JSON.stringify(request),
  });
}

/**
 * Remove um cartão salvo da conta (2026-11-02). `true` = removido (ou já não
 * existia — nos dois casos ele some da lista).
 */
export async function removeSavedCard(id: string): Promise<boolean> {
  if (API_URL === "") return false;
  try {
    const response = await fetchWithSession(`${API_URL}/payments/cards/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: HEADERS,
      cache: "no-store",
    });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

export function fetchPaymentStatus(id: string) {
  return call(`/payments/${encodeURIComponent(id)}/status`, { method: "GET" });
}

/** SÓ SANDBOX — o backend responde 404 em produção. */
export function sandboxPayPix(id: string) {
  return call(`/payments/${encodeURIComponent(id)}/sandbox/pix-pago`, { method: "POST" });
}

export async function fetchThreeDsToken(
  id: string,
): Promise<{ accessToken: string; environment: "SDB" | "PRD"; expiresAt: number; fields: Record<string, string> } | null> {
  if (API_URL === "") return null;
  try {
    const response = await fetchWithSession(
      `${API_URL}/payments/${encodeURIComponent(id)}/3ds-token`,
      { headers: HEADERS, cache: "no-store" },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as {
      data?: { accessToken?: string; environment?: string; expiresAt?: string; fields?: unknown };
    };
    const token = body.data?.accessToken;
    if (!token) return null;
    // Vencimento do token (2026-12-13). Backend antigo não manda: aí vale o que
    // ele sempre garantiu, 5 minutos — mais cedo recarrega, nunca mais tarde.
    const parsed = Date.parse(body.data?.expiresAt ?? "");
    const expiresAt = Number.isFinite(parsed) ? parsed : Date.now() + 5 * 60_000;
    return {
      accessToken: token,
      environment: body.data?.environment === "PRD" ? "PRD" : "SDB",
      expiresAt,
      fields: buyerFields(body.data?.fields),
    };
  } catch {
    return null;
  }
}

/**
 * Campos do comprador que o backend montou para o 3DS (2026-12-13): conta,
 * contato, histórico, itens, IP. Só `bpmpi_*` com texto curto — viram
 * `<input>` na página, e nada fora disso entra por aqui.
 */
export function buyerFields(raw: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return fields;
  for (const [key, value] of Object.entries(raw)) {
    if (/^bpmpi_[a-z0-9_]{1,60}$/i.test(key) && typeof value === "string" && value.length <= 300) {
      fields[key] = value;
    }
  }
  return fields;
}

export type CepAddress = { zipCode: string; street: string; district: string; city: string; state: string };

/**
 * Endereço pelo CEP (2026-12-13), pelo backend. `null` = não achou ou falhou:
 * a tela mostra os campos vazios para preencher à mão.
 */
export async function fetchCep(cep: string, signal?: AbortSignal): Promise<CepAddress | null> {
  const digits = cep.replace(/\D/g, "");
  if (API_URL === "" || digits.length !== 8) return null;
  try {
    const response = await fetch(`${API_URL}/payments/cep/${digits}`, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: Partial<CepAddress> | null };
    const data = body.data;
    if (!data || typeof data.city !== "string" || typeof data.state !== "string") return null;
    return {
      zipCode: digits,
      street: typeof data.street === "string" ? data.street : "",
      district: typeof data.district === "string" ? data.district : "",
      city: data.city,
      state: data.state,
    };
  } catch {
    return null;
  }
}

export type SopTokenResult =
  | { status: "off" }
  | { status: "error" }
  | { status: "ok"; accessToken: string; environment: "sandbox" | "production" };

/**
 * AccessToken do Silent Order Post (2026-11-27).
 * - `off`: módulo desligado no servidor — a tela segue com o cartão pelo
 *   backend, como antes;
 * - `error`: ligado mas falhou — a tela PARA (não cai no envio do número).
 */
export async function fetchSopToken(id: string): Promise<SopTokenResult> {
  if (API_URL === "") return { status: "off" };
  try {
    const response = await fetchWithSession(
      `${API_URL}/payments/${encodeURIComponent(id)}/sop-token`,
      { headers: HEADERS, cache: "no-store" },
    );
    // 404 = backend ainda sem a rota (o front costuma ir ao ar antes): desligado.
    if (response.status === 404) return { status: "off" };
    if (!response.ok) return { status: "error" };
    const body = (await response.json()) as {
      data?: { enabled?: boolean; accessToken?: string; environment?: string };
    };
    if (body.data?.enabled === false) return { status: "off" };
    const token = body.data?.accessToken;
    if (!token) return { status: "error" };
    return {
      status: "ok",
      accessToken: token,
      environment: body.data?.environment === "production" ? "production" : "sandbox",
    };
  } catch {
    return { status: "error" };
  }
}
