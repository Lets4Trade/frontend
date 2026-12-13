"use client";

import { fetchThreeDsToken, type ThreeDsPayload } from "./api";

/**
 * Autenticação 3DS 2.0 do DÉBITO no navegador, pelo script MPI da Braspag
 * (2026-09-24). Portado do `useThreeDS` do PodioTicket, que já passou pelos
 * tropeços do SDK em produção — os comentários com "lição" são de lá.
 *
 * Fluxo: token do MPI (pelo backend) → campos `bpmpi_*` na página → o SDK
 * conversa com a Cardinal, que decide entre aprovar direto (frictionless) ou
 * abrir o DESAFIO do banco num iframe (SMS, app) → o resultado (CAVV, ECI) vai
 * junto do pagamento para a Cielo.
 *
 * O que mudou em relação ao PodioTicket:
 * - O AMBIENTE (sandbox × produção) vem do BACKEND junto do token. Lá era uma
 *   variável de build separada, e SDK de um ambiente com token do outro dá
 *   "Invalid JWT" (lição: aconteceu em homologação).
 * - Os campos escondidos são APAGADOS ao terminar. Lá o número do cartão
 *   ficava num `<input>` no DOM até a página fechar.
 */

declare global {
  interface Window {
    bpmpi_config?: () => Record<string, unknown>;
    bpmpi_authenticate?: () => void;
  }
}

/**
 * `EXPIRED` (2026-12-13): o token que o script da Braspag guardou venceu — só
 * recarregando a página o script pega outro. O checkout avisa e recarrega.
 */
export type ThreeDsErrorCode = "FAILURE" | "UNSUPPORTED_BRAND" | "SDK_ERROR" | "TOKEN_ERROR" | "DISABLED" | "EXPIRED";

/** Detalhe do FAILURE quando a janela do banco fechou sem resposta (o checkout separa no log). */
export const CHALLENGE_CLOSED_DETAIL = "janela do banco fechou sem resposta";

export class ThreeDsError extends Error {
  constructor(
    readonly code: ThreeDsErrorCode,
    message: string,
    /** O que o SDK/banco disse (ReturnCode/ReturnMessage, exceção) — só para o log do backend. */
    readonly detail?: string,
  ) {
    super(message);
    this.name = "ThreeDsError";
  }
}

type AuthParams = {
  paymentId: string;
  /** Crédito desde 2026-11-27 (pedido do usuário); o débito saiu da loja em 2026-10-27. */
  method?: "Credit" | "Debit";
  /** Parcelas do crédito — o emissor vê o mesmo parcelamento da autorização. */
  installments?: number;
  /** Tem que ser IDÊNTICO ao valor cobrado: divergência invalida o CAVV. */
  amountCents: number;
  card: { number: string; holder: string; expiry: string };
  /** Endereço de cobrança e CPF digitados no checkout (2026-12-13). */
  billing?: BillingInfo;
};

/** Só dígitos no CPF e no CEP; UF com 2 letras. */
export type BillingInfo = {
  cpf: string;
  zipCode: string;
  street: string;
  streetNumber: string;
  district: string;
  city: string;
  state: string;
};

const SDK_URL = {
  PRD: "https://mpi.braspag.com.br/Scripts/BP.Mpi.3ds20.min.js",
  SDB: "https://mpisandbox.braspag.com.br/Scripts/BP.Mpi.3ds20.min.js",
} as const;

/** Desafio do banco pode esperar SMS/app: 5 minutos cobre o pior caso. */
const GLOBAL_TIMEOUT_MS = 5 * 60_000;
/** Iframe do desafio fechado sem resposta = cancelado na página do banco. */
const CHALLENGE_GRACE_MS = 15_000;
/** Id oficial do iframe do DESAFIO na Cardinal (Songbird v2). */
const CHALLENGE_IFRAME_ID = "Cardinal-CCA-IFrame";

const loaded: Partial<Record<keyof typeof SDK_URL, Promise<void>>> = {};

/**
 * Vencimento do token que o script guardou na carga (ver `installConfig`: ele
 * lê o `bpmpi_accesstoken` UMA vez, como a config). As tentativas seguintes na
 * mesma página usam esse token, não o novo que pedimos.
 */
const scriptTokenExpiresAt: Partial<Record<keyof typeof SDK_URL, number>> = {};
/** Folga para a tentativa (enroll + desafio + validação) caber no token. */
const TOKEN_SAFETY_MS = 3 * 60_000;
const EXPIRED_MESSAGE = "A verificação do banco expirou. Vamos recarregar a página para você tentar de novo.";

/**
 * Callbacks da tentativa EM ANDAMENTO.
 *
 * O script da Braspag chama `bpmpi_config()` UMA vez, quando carrega
 * (`var f = ft()` no BP.Mpi.3ds20.min.js), e guarda o objeto. Como o script só
 * carrega uma vez por página, trocar o `bpmpi_config` a cada tentativa não
 * adiantava: a 2ª tentativa em diante entregava o resultado aos callbacks da
 * 1ª, já encerrada — e a tela dizia "A verificação no banco não foi concluída"
 * mesmo com o cliente tendo confirmado no banco (2026-12-13, cliente que
 * tentou de novo depois de uma recusa). Agora o objeto fixo só repassa para
 * quem estiver tentando no momento.
 */
type SdkHandlers = {
  onSuccess: (event: unknown) => void;
  onUnenrolled: (event: unknown) => void;
  onFailure: (event: unknown) => void;
  onDisabled: (event: unknown) => void;
  onUnsupportedBrand: (event: unknown) => void;
  onError: (event: unknown) => void;
};
let activeHandlers: SdkHandlers | null = null;

function installConfig(environment: keyof typeof SDK_URL) {
  const relay = (name: keyof SdkHandlers) => (event: unknown) => activeHandlers?.[name](event);
  // O SDK chama `bpmpi_config()` — tem que ser FUNÇÃO (lição: objeto dá
  // "bpmpi_config is not a function").
  window.bpmpi_config = () => ({
    Environment: environment,
    Debug: environment === "SDB",
    onReady: () => {},
    onSuccess: relay("onSuccess"),
    onUnenrolled: relay("onUnenrolled"),
    onFailure: relay("onFailure"),
    onDisabled: relay("onDisabled"),
    onUnsupportedBrand: relay("onUnsupportedBrand"),
    onError: relay("onError"),
  });
}

function loadSdk(environment: keyof typeof SDK_URL): Promise<void> {
  loaded[environment] ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL[environment];
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      delete loaded[environment];
      // Detalhe no log (2026-12-10): sem ele, "script bloqueado" (CSP,
      // bloqueador, rede) chegava como `sdk_error` mudo.
      reject(
        new ThreeDsError(
          "SDK_ERROR",
          "Não conseguimos carregar a verificação do banco. Confira sua conexão.",
          "script do 3DS não carregou",
        ),
      );
    };
    document.head.appendChild(script);
  });
  return loaded[environment]!;
}

/**
 * O SDK lê os campos pela CLASSE (`input.bpmpi_accesstoken`), não pelo id —
 * lição: criado com id, o `/3ds/init` volta 401.
 */
function setField(className: string, value: string) {
  let input = document.querySelector<HTMLInputElement>(`input.${CSS.escape(className)}`);
  if (!input) {
    input = document.createElement("input");
    input.type = "hidden";
    input.className = className;
    input.dataset.threeDs = "";
    document.body.appendChild(input);
  }
  input.value = value;
}

/**
 * Endereço de cobrança nos formatos da tabela de classes da Cielo: CEP com 8
 * dígitos, UF com 2 letras, rua + número em `street1` (até 60) e bairro em
 * `street2`. Campo vazio fica fora.
 */
export function billingFields(billing: BillingInfo): Record<string, string> {
  const cut = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);
  const street1 = cut([billing.street, billing.streetNumber].map((part) => part.trim()).filter(Boolean).join(", "), 60);
  const fields: Record<string, string> = {
    bpmpi_billto_customerid: billing.cpf.replace(/\D/g, ""),
    bpmpi_billto_zipcode: billing.zipCode.replace(/\D/g, "").slice(0, 8),
    bpmpi_billto_city: cut(billing.city, 50),
    bpmpi_billto_state: cut(billing.state, 2).toUpperCase(),
    bpmpi_billto_country: "BR",
  };
  if (street1) fields.bpmpi_billto_street1 = street1;
  const district = cut(billing.district, 60);
  if (district) fields.bpmpi_billto_street2 = district;
  return fields;
}

function setBillingFields(billing: BillingInfo) {
  for (const [name, value] of Object.entries(billingFields(billing))) setField(name, value);
}

function clearFields() {
  document.querySelectorAll("input[data-three-ds]").forEach((input) => input.remove());
}

/** A doc passa o objeto direto; algumas versões do SDK embrulham em `detail`. */
function detail<T>(event: unknown): T {
  if (event && typeof event === "object" && "detail" in event && (event as { detail: unknown }).detail) {
    return (event as { detail: T }).detail;
  }
  return event as T;
}

/** Textos de recusa por forma de pagamento (o cliente lê na tela do checkout). */
const MESSAGES = {
  Credit: {
    failure: "O banco não confirmou a compra no cartão. Tente de novo, use outro cartão ou pague com PIX.",
    disabled: "Verificação do banco indisponível no momento.",
    brand: "Esta bandeira não participa da verificação do banco.",
  },
  Debit: {
    failure: "O banco não autorizou a compra no débito. Use outro cartão ou PIX.",
    disabled: "Débito indisponível no momento. Use crédito ou PIX.",
    brand: "Esta bandeira não aceita débito online. Use crédito ou PIX.",
  },
} as const;

/** Débito: mantido pelo nome de antes (o 3DS nasceu nele, 2026-09-24). */
export function authenticateDebit(params: AuthParams): Promise<ThreeDsPayload> {
  return authenticateCard({ ...params, method: "Debit", installments: 1 });
}

/**
 * Crédito (2026-11-27): mesma verificação do débito. Com CAVV a venda vai à
 * Cielo como AUTENTICADA e o risco de chargeback por fraude passa ao banco.
 */
export function authenticateCredit(params: AuthParams): Promise<ThreeDsPayload> {
  return authenticateCard({ ...params, method: "Credit" });
}

async function authenticateCard(params: AuthParams & { method: "Credit" | "Debit" }): Promise<ThreeDsPayload> {
  const token = await fetchThreeDsToken(params.paymentId);
  if (!token) {
    throw new ThreeDsError("TOKEN_ERROR", "Não conseguimos iniciar a verificação do banco. Tente de novo.");
  }
  // Script já carregado nesta página com um token que vence antes de a
  // tentativa terminar: ela voltaria 401. Melhor recarregar já.
  const kept = scriptTokenExpiresAt[token.environment];
  if (loaded[token.environment] && kept !== undefined && kept - Date.now() < TOKEN_SAFETY_MS) {
    throw new ThreeDsError("EXPIRED", EXPIRED_MESSAGE, "token do script vencido");
  }

  const [month, year] = params.card.expiry.split("/");
  // Dados do comprador (2026-12-13): a Cielo marca nome, endereço, IP, canal,
  // site e tipo de compra como obrigatórios, e "quanto maior a quantidade de
  // campos parametrizados, é maior a chance de ter uma autenticação
  // transparente". Até aqui iam só cartão e valor — e o Nubank recusava quase
  // sempre. Primeiro o que o backend montou; os campos abaixo vêm por cima.
  for (const [name, value] of Object.entries(token.fields ?? {})) setField(name, value);
  if (params.billing) setBillingFields(params.billing);
  setField("bpmpi_auth", "true");
  setField("bpmpi_auth_notifyonly", "false");
  setField("bpmpi_auth_suppresschallenge", "false");
  setField("bpmpi_accesstoken", token.accessToken);
  setField("bpmpi_ordernumber", params.paymentId);
  // ISO 4217 numérico — o SDK não aceita "BRL".
  setField("bpmpi_currency", "986");
  setField("bpmpi_totalamount", String(params.amountCents));
  setField("bpmpi_installments", String(params.installments ?? 1));
  // "Credit"/"Debit" em Title Case: em cartão múltiplo, é o que diz QUAL função autenticar.
  setField("bpmpi_paymentmethod", params.method);
  setField("bpmpi_cardnumber", params.card.number);
  setField("bpmpi_cardexpirationmonth", month);
  setField("bpmpi_cardexpirationyear", `20${year}`);
  // `bpmpi_cardalias` ia com o nome do titular até 2026-12-13, mas é o APELIDO
  // do cartão na loja (cartão salvo) — não temos, então não vai.

  try {
    return await runSdk(token.environment, MESSAGES[params.method], token.expiresAt);
  } finally {
    clearFields();
  }
}

function runSdk(
  environment: keyof typeof SDK_URL,
  messages: (typeof MESSAGES)[keyof typeof MESSAGES],
  tokenExpiresAt: number,
): Promise<ThreeDsPayload> {
  return new Promise<ThreeDsPayload>((resolve, reject) => {
    let settled = false;
    let cardinalRetried = false;
    let challengeIframe: Element | null = null;
    // Quando a janela do banco apareceu — vai no log se ela fechar sem resposta.
    let challengeOpenedAt: number | null = null;

    const finish = (done: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      observer.disconnect();
      if (activeHandlers === handlers) activeHandlers = null;
      done();
    };
    const fail = (code: ThreeDsErrorCode, message: string, detail?: string) =>
      finish(() => reject(new ThreeDsError(code, message, detail)));

    const timeout = setTimeout(
      () => fail("SDK_ERROR", "A verificação do banco demorou demais. Tente de novo.", "timeout"),
      GLOBAL_TIMEOUT_MS,
    );

    // Lição do PodioTicket: fechar o desafio na página do banco, em vários
    // emissores, remove o iframe SEM chamar nenhum callback — e a tela ficaria
    // "processando" até o teto de 5 minutos. Iframe do desafio sumiu e nada
    // chegou em 15 s = cancelado.
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of Array.from(mutation.addedNodes)) {
          if (!(node instanceof Element)) continue;
          const iframe = node.id === CHALLENGE_IFRAME_ID ? node : node.querySelector(`#${CHALLENGE_IFRAME_ID}`);
          if (iframe) {
            challengeIframe = iframe;
            challengeOpenedAt ??= Date.now();
          }
        }
        for (const node of Array.from(mutation.removedNodes)) {
          if (!challengeIframe) continue;
          if (node === challengeIframe || (node instanceof Element && node.contains(challengeIframe))) {
            challengeIframe = null;
            // Quanto tempo a janela ficou aberta (até fechar, sem a espera abaixo).
            const openFor = challengeOpenedAt ? Math.round((Date.now() - challengeOpenedAt) / 1000) : null;
            setTimeout(() => {
              if (!settled && !challengeIframe) {
                fail(
                  "FAILURE",
                  "A verificação no banco não foi concluída. Tente de novo.",
                  `${CHALLENGE_CLOSED_DETAIL}${openFor !== null ? ` (aberta por ${openFor} s)` : ""}`,
                );
              }
            }, CHALLENGE_GRACE_MS);
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const authenticate = () => {
      if (typeof window.bpmpi_authenticate !== "function") {
        fail("SDK_ERROR", "Não conseguimos carregar a verificação do banco.", "bpmpi_authenticate ausente");
        return;
      }
      try {
        window.bpmpi_authenticate();
      } catch (error) {
        // Lição: na 1ª chamada o SDK usa a Cardinal antes de ela carregar.
        if (!cardinalRetried && /Cardinal is not defined/i.test(String((error as Error)?.message))) {
          cardinalRetried = true;
          setTimeout(() => !settled && authenticate(), 1000);
          return;
        }
        fail("SDK_ERROR", "Erro na verificação do banco. Tente de novo.", `exceção: ${String((error as Error)?.message ?? error)}`);
      }
    };

    const handlers: SdkHandlers = {
      onSuccess: (event: unknown) => {
        const d = detail<{ Cavv?: string; Eci?: string; Xid?: string; ReferenceId?: string; Version?: string }>(event);
        finish(() =>
          resolve({
            cavv: d.Cavv || undefined,
            eci: String(d.Eci ?? ""),
            xid: d.Xid || undefined,
            referenceId: d.ReferenceId || undefined,
            version: d.Version || undefined,
          }),
        );
      },
      // Cartão fora do 3DS: segue sem CAVV e a Cielo manda para o banco.
      onUnenrolled: (event: unknown) => {
        const d = detail<{ Eci?: string }>(event);
        finish(() => resolve({ eci: String(d.Eci ?? "") }));
      },
      onFailure: (event: unknown) => {
        const d = detail<{ Eci?: string; Version?: string }>(event);
        fail("FAILURE", messages.failure, `onFailure eci ${d?.Eci ?? "-"} versão ${d?.Version ?? "-"}${challengeOpenedAt ? " (com janela do banco)" : ""}`);
      },
      onDisabled: () => fail("DISABLED", messages.disabled),
      onUnsupportedBrand: () => fail("UNSUPPORTED_BRAND", messages.brand),
      onError: (event: unknown) => {
        const d = detail<{ ReturnCode?: string; ReturnMessage?: string }>(event);
        if (!cardinalRetried && /Cardinal is not defined/i.test(String(d?.ReturnMessage ?? ""))) {
          cardinalRetried = true;
          setTimeout(() => !settled && authenticate(), 1000);
          return;
        }
        // Token recusado pela Braspag (o script responde "MPI900 ... (401)"):
        // rede de segurança do `EXPIRED`, caso o token caia antes da hora.
        if (d?.ReturnCode === "MPI900" && /\(401\)/.test(String(d?.ReturnMessage ?? ""))) {
          fail("EXPIRED", EXPIRED_MESSAGE, `onError ${d.ReturnCode}: ${d.ReturnMessage ?? "-"}`);
          return;
        }
        // Diagnóstico (2026-12-09): venda real recusada com "sdk_error" e nada
        // dizia o porquê. Vai o código e o texto do SDK, nunca dado do cartão.
        fail("SDK_ERROR", "Erro na verificação do banco. Tente de novo.", `onError ${d?.ReturnCode ?? "-"}: ${d?.ReturnMessage ?? "-"}`);
      },
    };
    activeHandlers = handlers;
    installConfig(environment);
    // 1ª carga nesta página: é este o token que o script vai guardar.
    if (!loaded[environment]) scriptTokenExpiresAt[environment] = tokenExpiresAt;

    loadSdk(environment)
      .then(authenticate)
      .catch((error: unknown) =>
        fail(
          "SDK_ERROR",
          error instanceof ThreeDsError ? error.message : "Não conseguimos carregar a verificação do banco.",
          error instanceof ThreeDsError ? error.detail : `carga: ${String((error as Error)?.message ?? error)}`,
        ),
      );
  });
}
