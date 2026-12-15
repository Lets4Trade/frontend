"use client";

/**
 * Silent Order Post da Braspag (2026-11-27, pedido do usuário): o cartão vai do
 * NAVEGADOR direto à Braspag, que devolve um token. O número, a validade e o
 * CVV nunca passam pelo nosso backend — se o servidor for comprometido, não há
 * cartão para levar, e o escopo PCI da loja encolhe.
 *
 * Fluxo: AccessToken do SOP (backend, um por cartão) → campos com as classes
 * `bp-sop-*` que o script lê → `bpSop_silentOrderPost(opções)` → `onSuccess`
 * com o `PaymentToken` (uso único) ou, com `enableTokenize`, o `CardToken`
 * (cartão salvo). Mesmo padrão dos campos escondidos do 3DS (`threeDs.ts`),
 * apagados ao terminar.
 *
 * Script: um só endereço para sandbox e produção (o ambiente vai nas opções).
 * A CSP do `/checkout` libera `www.pagador.com.br` em `next.config.ts`.
 */

declare global {
  interface Window {
    bpSop_silentOrderPost?: (options: Record<string, unknown>) => void;
  }
}

const SCRIPT_URL = "https://www.pagador.com.br/post/scripts/silentorderpost-1.0.min.js";
/** A Braspag responde em segundos; 60 s cobre rede ruim sem prender o botão. */
const TIMEOUT_MS = 60_000;

export class SopError extends Error {
  constructor(
    message: string,
    /** O que a Braspag respondeu (código HTTP e motivo) — só para o log, nunca dado do cartão. */
    readonly detail?: string,
    /** Falha de rede ou da Braspag (não do cartão): vale tentar de novo. */
    readonly transient = false,
  ) {
    super(message);
    this.name = "SopError";
  }
}

/**
 * Nada foi cobrado: a venda só existe depois do token (`/pay`), e aqui ele nem
 * chegou a ser criado.
 */
const UNREACHABLE_MESSAGE =
  "Não conseguimos falar com o sistema seguro do cartão. Nada foi cobrado. Tente por outra rede (Wi-Fi ou 4G), desligue o bloqueador de anúncios ou pague com PIX.";

/**
 * 0 = o navegador não leu resposta nenhuma: rede, bloqueador OU erro 500 da
 * Braspag, que vem sem cabeçalho CORS (conferido em 2026-12-15).
 */
function isTransient(error: unknown): boolean {
  const code = Number((error as { Code?: unknown } | null | undefined)?.Code ?? NaN);
  return code === 0 || code >= 500;
}

/**
 * Resposta de erro do script (2026-12-13): `{ Code: 400, Response: [...] }` ou
 * `{ Code, Text }`. Até aqui era descartada e o log dizia só "não conseguimos
 * validar o cartão", sem o porquê. Sequências de dígitos viram "#".
 */
export function sopErrorDetail(error: unknown): string {
  if (!error || typeof error !== "object") return `onError ${String(error)}`.slice(0, 250);
  const { Code, Response, Text } = error as { Code?: unknown; Response?: unknown; Text?: unknown };
  let body = "";
  try {
    body = JSON.stringify(Response ?? Text ?? error) ?? "";
  } catch {
    body = String(Response ?? Text ?? "");
  }
  return `HTTP ${String(Code ?? "-")}: ${body}`.replace(/\d{6,}/g, "#").slice(0, 250);
}

export type SopCard = { holder: string; number: string; expiry: string; cvv: string };

export type SopResult = { paymentToken?: string; cardToken?: string };

let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      // Sem remover, cada nova tentativa deixaria mais um <script> morto na página.
      script.remove();
      reject(new SopError(UNREACHABLE_MESSAGE, "script não carregou", true));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** O script lê os campos pela CLASSE. Escondidos e apagados no fim. */
function setField(className: string, value: string) {
  let input = document.querySelector<HTMLInputElement>(`input.${CSS.escape(className)}`);
  if (!input) {
    input = document.createElement("input");
    input.type = "hidden";
    input.className = className;
    input.dataset.sop = "";
    document.body.appendChild(input);
  }
  input.value = value;
}

function clearFields() {
  document.querySelectorAll("input[data-sop]").forEach((input) => input.remove());
}

/** Nomes dos campos que a Braspag recusou (sem os valores), para o log. */
function invalidFields(results: unknown): string {
  const list = Array.isArray(results) ? results : [];
  return list.map((item) => String((item as { Field?: unknown })?.Field ?? "?")).join(", ").slice(0, 200) || "-";
}

/** Primeiro campo inválido que a Braspag apontou, como texto para a tela. */
function invalidMessage(results: unknown): string {
  const list = Array.isArray(results) ? results : [];
  const first = list[0] as { Field?: string; Message?: string } | undefined;
  return first?.Message ? `Confira os dados do cartão: ${first.Message}` : "Confira os dados do cartão.";
}

/**
 * Tokeniza o cartão na Braspag. `tokenize` = "salvar cartão" marcado: devolve o
 * `CardToken` (permanente) em vez do `PaymentToken` (uso único).
 */
export async function tokenizeCard(params: {
  accessToken: string;
  environment: "sandbox" | "production";
  card: SopCard;
  tokenize: boolean;
}): Promise<SopResult> {
  await loadScript();
  if (typeof window.bpSop_silentOrderPost !== "function") {
    throw new SopError("Não conseguimos carregar o pagamento seguro do cartão.");
  }

  const [month, year] = params.card.expiry.split("/");
  setField("bp-sop-cardtype", "creditCard");
  setField("bp-sop-cardholdername", params.card.holder);
  setField("bp-sop-cardnumber", params.card.number);
  // A Braspag pede MM/AAAA.
  setField("bp-sop-cardexpirationdate", `${month}/20${year}`);
  // O script lê `.bp-sop-cardcvv` (o manual da Cielo escreve "cardcvvc", que o
  // script não procura: o CVV ia vazio e a compra parava em "campo inválido").
  setField("bp-sop-cardcvv", params.card.cvv);

  try {
    return await new Promise<SopResult>((resolve, reject) => {
      let settled = false;
      const finish = (done: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        done();
      };
      const timer = setTimeout(
        () => finish(() => reject(new SopError("O pagamento seguro do cartão demorou demais. Tente de novo."))),
        TIMEOUT_MS,
      );

      window.bpSop_silentOrderPost!({
        accessToken: params.accessToken,
        environment: params.environment,
        language: "PT",
        enableTokenize: params.tokenize,
        // Nome exato que o script lê (minúsculo); CVV obrigatório.
        cvvrequired: true,
        enableBinQuery: false,
        enableVerifyCard: false,
        onSuccess: (response: { PaymentToken?: string; CardToken?: string }) =>
          finish(() => {
            const result: SopResult = params.tokenize
              ? { cardToken: response?.CardToken }
              : { paymentToken: response?.PaymentToken };
            if (!result.cardToken && !result.paymentToken) {
              reject(new SopError("Não conseguimos validar o cartão. Tente de novo."));
              return;
            }
            resolve(result);
          }),
        onError: (error: unknown) =>
          finish(() =>
            reject(
              isTransient(error)
                ? new SopError(UNREACHABLE_MESSAGE, sopErrorDetail(error), true)
                : new SopError("Não conseguimos validar o cartão. Tente de novo ou pague com PIX.", sopErrorDetail(error)),
            ),
          ),
        onInvalid: (results: unknown) =>
          finish(() => reject(new SopError(invalidMessage(results), `onInvalid ${invalidFields(results)}`))),
      });
    });
  } finally {
    clearFields();
  }
}

type SopAccess = { accessToken: string; environment: "sandbox" | "production" };

/** Esperas entre as tentativas: 3 no total, dentro do limite de 10 tokens/min do backend. */
const RETRY_DELAYS_MS = [1_500, 3_000];
const PROBE_TIMEOUT_MS = 5_000;

/**
 * O navegador alcança a Braspag? Separa no log "rede/bloqueador do cliente" de
 * "Braspag no ar, mas com erro" — os dois chegam como HTTP 0. `no-cors`: só
 * interessa se houve resposta, não o conteúdo.
 */
async function braspagReachable(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await fetch(SCRIPT_URL, { mode: "no-cors", cache: "no-store", signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `tokenizeCard` com nova tentativa em falha de rede ou da Braspag (2026-12-15).
 * Até aqui UMA falha passageira parava a compra, e o cliente refazia até a
 * verificação do banco. Repetir é seguro: aqui só se cria o token, nada é
 * cobrado. Recusa de dado (400, campo inválido) não repete.
 *
 * Cada tentativa pede outro AccessToken (é um por cartão). `renew` devolvendo
 * `null` encerra: nunca se cai no envio do número ao nosso servidor.
 */
export async function tokenizeCardWithRetry(params: {
  access: SopAccess;
  renew: () => Promise<SopAccess | null>;
  card: SopCard;
  tokenize: boolean;
}): Promise<SopResult> {
  let access = params.access;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await tokenizeCard({ ...access, card: params.card, tokenize: params.tokenize });
    } catch (error) {
      if (!(error instanceof SopError) || !error.transient) throw error;
      const delay = RETRY_DELAYS_MS[attempt - 1];
      let next: SopAccess | null = null;
      if (delay !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        next = await params.renew();
      }
      if (!next) {
        const reach = (await braspagReachable()) ? "Braspag alcançável" : "Braspag inalcançável";
        throw new SopError(error.message, `tentativa ${attempt}, ${reach}, ${error.detail ?? "-"}`, true);
      }
      access = next;
    }
  }
}
