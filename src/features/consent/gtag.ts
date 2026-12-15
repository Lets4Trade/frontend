import type { ConsentChoices } from "./consent";
import type { PurchaseUserData } from "./purchaseUserData";

/**
 * Google tag (gtag.js) — Google Ads + Google Analytics 4 (2026-11-03) — e
 * Google Tag Manager (2026-12-05).
 *
 * ── Configuração ───────────────────────────────────────────────────────────
 * `NEXT_PUBLIC_GOOGLE_TAG_IDS` = IDs separados por vírgula (`AW-123,G-ABC`).
 * `NEXT_PUBLIC_GOOGLE_ADS_PURCHASE` = "rótulo" da conversão de compra no Ads
 * (`AW-123/AbCdEf`).
 * `NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP` = conversão "Clicou no Botão de WhatsApp"
 * (`AW-123/AbCdEf`, 2026-12-05): dispara no clique de qualquer link do WhatsApp.
 * A conta (`AW-123`) de cada conversão entra sozinha no `config` — não precisa
 * repetir em `NEXT_PUBLIC_GOOGLE_TAG_IDS`.
 * `NEXT_PUBLIC_GTM_ID` = contêiner do Tag Manager (`GTM-ABC123`).
 * Todos vazios → nada do Google carrega e a CSP não abre.
 *
 * GTM e gtag juntos: se o contêiner do GTM TAMBÉM tiver a tag de conversão do
 * Ads, a mesma compra conta duas vezes — a conversão fica num lugar só.
 * O `<noscript>` do GTM (iframe para quem está sem JavaScript) NÃO entra: ele
 * não tem como esperar o aviso de cookies.
 * Por variável de ambiente, e não pelo painel: o ID decide QUE script roda na
 * página e que domínios a CSP libera — mudar isso é deploy, não edição de texto.
 *
 * ── Consent Mode v2, modo BÁSICO ───────────────────────────────────────────
 * O gtag.js só baixa DEPOIS que a pessoa aceita Medição ou Publicidade. O modo
 * "avançado" do Google carregaria o script para todo mundo e mandaria pings
 * sem cookie mesmo recusado — ainda é dado (IP, página) indo para o Google sem
 * consentimento, o que não fecha com a LGPD. Custa: o Ads perde a "modelagem"
 * das conversões de quem recusou.
 *
 * Mapa: Medição → `analytics_storage`; Publicidade → `ad_storage`,
 * `ad_user_data`, `ad_personalization`.
 *
 * Dado pessoal: só na compra, e só com Publicidade aceita — o SHA-256 do e-mail
 * e do telefone ("conversões otimizadas", 2026-12-15, pedido do usuário; ver
 * `purchaseUserData.ts`). O resto é valor, moeda e o id do pagamento.
 */

const ID_PATTERN = /^(AW|G|GT|DC)-[A-Z0-9]{4,20}$/;
const CONVERSION_PATTERN = /^AW-[0-9]{4,20}\/[A-Za-z0-9_-]{4,64}$/;
const GTM_PATTERN = /^GTM-[A-Z0-9]{4,20}$/;

/** Lido no build (NEXT_PUBLIC_*). Inválido é DESCARTADO — vai para uma URL de script. */
export function googleTagIds(raw = process.env.NEXT_PUBLIC_GOOGLE_TAG_IDS): string[] {
  return (raw ?? "")
    .split(",")
    .map((id) => id.trim().toUpperCase())
    .filter((id) => ID_PATTERN.test(id));
}

export function purchaseConversion(raw = process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE): string | null {
  const value = (raw ?? "").trim();
  return CONVERSION_PATTERN.test(value) ? value : null;
}

/** Contêiner do Tag Manager. Inválido é DESCARTADO — vai para uma URL de script. */
export function googleTagManagerId(raw = process.env.NEXT_PUBLIC_GTM_ID): string | null {
  const value = (raw ?? "").trim().toUpperCase();
  return GTM_PATTERN.test(value) ? value : null;
}

export function whatsappConversion(raw = process.env.NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP): string | null {
  return purchaseConversion(raw);
}

/** IDs do `config`: os listados + a conta de cada conversão, sem repetir. */
export function configuredTagIds(
  ids = googleTagIds(),
  conversions: (string | null)[] = [purchaseConversion(), whatsappConversion()],
): string[] {
  const accounts = conversions.filter((c): c is string => !!c).map((c) => c.split("/")[0]);
  return [...new Set([...ids, ...accounts])];
}

/** Link que abre o WhatsApp: `wa.me`, `api.whatsapp.com`, `web.whatsapp.com`, `whatsapp://`. */
export function isWhatsappHref(href: string | null | undefined): boolean {
  if (!href) return false;
  try {
    const url = new URL(href, "https://x.invalid");
    if (url.protocol === "whatsapp:") return true;
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    return url.hostname === "wa.me" || url.hostname === "api.whatsapp.com" || url.hostname === "web.whatsapp.com";
  } catch {
    return false;
  }
}

type ConsentState = "granted" | "denied";

export function consentModeOf(choices: ConsentChoices): Record<string, ConsentState> {
  const ads: ConsentState = choices.marketing ? "granted" : "denied";
  return {
    analytics_storage: choices.measurement ? "granted" : "denied",
    ad_storage: ads,
    ad_user_data: ads,
    ad_personalization: ads,
  };
}

type Gtag = (...args: unknown[]) => void;
type GtagWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag };

let gtmStarted = false;
/** Publicidade aceita AGORA — decide se os dados do comprador acompanham a compra. */
let marketingGranted = false;

/**
 * Cria a fila do gtag (antes do script chegar, os comandos esperam nela) com o
 * consentimento JÁ decidido, configura os IDs e, com GTM, marca o início do
 * contêiner — DEPOIS do consentimento, para o GTM já nascer sabendo. Idempotente.
 */
export function initGoogleTag(ids: string[], choices: ConsentChoices, gtmId: string | null = null): void {
  const w = window as GtagWindow;
  if (w.gtag) return;
  w.dataLayer = w.dataLayer ?? [];
  marketingGranted = choices.marketing;
  // `arguments`, não `...args`: o gtag.js só reconhece o objeto `arguments`.
  w.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  w.gtag("consent", "default", consentModeOf(choices));
  // Sem Publicidade aceita, o Ads não grava cookie nem lê identificador de clique.
  w.gtag("set", "ads_data_redaction", !choices.marketing);
  w.gtag("js", new Date());
  for (const id of ids) w.gtag("config", id);
  if (gtmId) {
    w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    gtmStarted = true;
  }
  // Compra que chegou antes do Google estar pronto (ver `trackPurchase`).
  const queued = waiting.splice(0);
  for (const purchase of queued) trackPurchase(purchase);
}

export function updateGoogleConsent(choices: ConsentChoices): void {
  const w = window as GtagWindow;
  if (!w.gtag) return;
  marketingGranted = choices.marketing;
  w.gtag("consent", "update", consentModeOf(choices));
  w.gtag("set", "ads_data_redaction", !choices.marketing);
}

const sent = new Set<string>();
/**
 * Compras que chegaram ANTES do `initGoogleTag` (2026-12-08). Abrir ou
 * recarregar a tela do pagamento já aprovado monta a tela antes do Google tag
 * (o efeito dela roda primeiro, e o consentimento só é lido depois da
 * hidratação): sem a fila, o `purchase` se perdia. Sem consentimento a fila
 * nunca é enviada — fica só na memória da aba.
 */
type Purchase = { id: string; amountCents: number; userData?: PurchaseUserData | null };
const waiting: Purchase[] = [];

/**
 * Compra aprovada → evento `purchase` (GA4) + conversão de compra (Ads). Com
 * GTM, também o `purchase` no formato de e-commerce do dataLayer, para servir
 * de acionador dentro do contêiner.
 * Sem gtag carregado (sem ID ou sem consentimento) não faz nada. O
 * `transaction_id` faz o Google descartar repetição (recarregar a tela).
 */
export function trackPurchase({ id, amountCents, userData }: Purchase): void {
  const w = window as GtagWindow;
  if (sent.has(id)) return;
  if (!w.gtag) {
    if (!waiting.some((p) => p.id === id)) waiting.push({ id, amountCents, userData });
    return;
  }
  sent.add(id);
  const value = Math.round(amountCents) / 100;
  const user = marketingGranted && userData ? userData : undefined;
  // Com GTM, a compra é DO CONTÊINER (2026-12-08): vai só o evento da camada de
  // dados. O `gtag('event','purchase')` aparecia no Tag Assistant como um segundo
  // "purchase" que não aciona tag nenhuma (só manda hit à Tag do Google) e
  // confundia o teste — além do risco de contar a compra também por ele.
  if (gtmStarted) {
    // `ecommerce: null` antes: o GTM mescla objetos, e um e-commerce anterior vazaria neste.
    w.dataLayer!.push({ ecommerce: null });
    // `user_data` vai sempre, mesmo vazio: o GTM guarda o último valor, e o de
    // outra conta nesta aba vazaria nesta compra.
    w.dataLayer!.push({
      event: "purchase",
      ecommerce: { transaction_id: id, value, currency: "BRL" },
      user_data: user,
    });
    return;
  }
  if (user) w.gtag("set", "user_data", user);
  w.gtag("event", "purchase", { transaction_id: id, value, currency: "BRL" });
  const conversion = purchaseConversion();
  if (conversion) {
    w.gtag("event", "conversion", { send_to: conversion, transaction_id: id, value, currency: "BRL" });
  }
}

/**
 * Clique num link do WhatsApp → conversão "Clicou no Botão de WhatsApp" (Ads).
 * Sem gtag carregado (sem ID ou sem consentimento) não faz nada. Cada clique
 * conta; "uma por clique do anúncio" é escolha da conversão, lá no Ads.
 *
 * Com GTM, a conversão é DO CONTÊINER (2026-12-08): o GTM-W4KMWRR6 tem a tag
 * de conversão do Ads no clique em link `wa.me`, e mandar também daqui contava
 * cada clique DUAS vezes (visto na rede: dois `pagead/conversion` com o mesmo
 * rótulo). Aqui vai só o `whatsapp_click` para o dataLayer. Sem GTM, o código
 * manda a conversão sozinho, como antes.
 */
export function trackWhatsappClick(): void {
  const w = window as GtagWindow;
  if (!w.gtag) return;
  if (gtmStarted) {
    w.dataLayer!.push({ event: "whatsapp_click" });
    return;
  }
  const conversion = whatsappConversion();
  if (conversion) w.gtag("event", "conversion", { send_to: conversion });
}

/** Só para testes: o GTM "iniciado" vive no módulo. */
export function resetGoogleTagForTests(): void {
  gtmStarted = false;
  marketingGranted = false;
  waiting.length = 0;
}
