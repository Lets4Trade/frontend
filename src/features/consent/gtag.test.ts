import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consentModeOf,
  googleTagIds,
  configuredTagIds,
  googleTagManagerId,
  initGoogleTag,
  isWhatsappHref,
  purchaseConversion,
  resetGoogleTagForTests,
  trackPurchase,
  trackWhatsappClick,
  updateGoogleConsent,
  whatsappConversion,
} from "./gtag";

type W = Window & { dataLayer?: unknown[]; gtag?: unknown };
const w = window as W;
const calls = () =>
  (w.dataLayer ?? []).filter((x) => !isPlainObject(x)).map((args) => Array.from(args as IArguments));
const objects = () => (w.dataLayer ?? []).filter(isPlainObject);
function isPlainObject(x: unknown): x is Record<string, unknown> {
  return Object.prototype.toString.call(x) === "[object Object]";
}

afterEach(() => {
  delete w.dataLayer;
  delete w.gtag;
  resetGoogleTagForTests();
});

describe("googleTagManagerId", () => {
  it("só GTM-XXXX (o ID vai para a URL do script)", () => {
    expect(googleTagManagerId(" gtm-w4kmwrr6 ")).toBe("GTM-W4KMWRR6");
    expect(googleTagManagerId("GTM-1\"><script>")).toBeNull();
    expect(googleTagManagerId("AW-123456789")).toBeNull();
    expect(googleTagManagerId(undefined)).toBeNull();
  });
});

describe("WhatsApp", () => {
  it("reconhece os links do WhatsApp e só eles", () => {
    expect(isWhatsappHref("https://wa.me/5511912345678?text=oi")).toBe(true);
    expect(isWhatsappHref("https://api.whatsapp.com/send?phone=5511")).toBe(true);
    expect(isWhatsappHref("whatsapp://send?phone=5511")).toBe(true);
    expect(isWhatsappHref("https://wa.me.evil.com/55")).toBe(false);
    expect(isWhatsappHref("/jogos")).toBe(false);
    expect(isWhatsappHref("javascript:alert(1)")).toBe(false);
    expect(isWhatsappHref(null)).toBe(false);
  });

  it("a conta da conversão entra no config sem repetir", () => {
    expect(configuredTagIds(["AW-10969880523"], ["AW-16966090420/LuhICPulkL4aELT9h5o_", null])).toEqual([
      "AW-10969880523",
      "AW-16966090420",
    ]);
    expect(configuredTagIds(["AW-16966090420"], ["AW-16966090420/LuhICPulkL4aELT9h5o_"])).toEqual(["AW-16966090420"]);
  });

  it("clique manda a conversão configurada", () => {
    expect(whatsappConversion("AW-16966090420/LuhICPulkL4aELT9h5o_")).toBe("AW-16966090420/LuhICPulkL4aELT9h5o_");
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP", "AW-16966090420/LuhICPulkL4aELT9h5o_");
    initGoogleTag(["AW-16966090420"], { measurement: false, media: false, marketing: true });
    trackWhatsappClick();
    expect(calls()).toContainEqual(["event", "conversion", { send_to: "AW-16966090420/LuhICPulkL4aELT9h5o_" }]);
    vi.unstubAllEnvs();
  });

  it("com GTM, a conversão fica com o contêiner: o clique vai só ao dataLayer (sem contar duas vezes)", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP", "AW-16966090420/LuhICPulkL4aELT9h5o_");
    initGoogleTag(["AW-16966090420"], { measurement: false, media: false, marketing: true }, "GTM-W4KMWRR6");
    trackWhatsappClick();
    expect(calls().some((args) => args[0] === "event" && args[1] === "conversion")).toBe(false);
    expect(objects().some((o) => o.event === "whatsapp_click")).toBe(true);
    vi.unstubAllEnvs();
  });

  it("sem consentimento (sem gtag), o clique não vai a lugar nenhum", () => {
    trackWhatsappClick();
    expect(w.dataLayer).toBeUndefined();
  });
});

describe("Tag Manager", () => {
  it("início do contêiner vem DEPOIS do consentimento padrão", () => {
    initGoogleTag([], { measurement: false, media: false, marketing: true }, "GTM-W4KMWRR6");
    const layer = w.dataLayer ?? [];
    const consentAt = layer.findIndex((x) => !isPlainObject(x) && Array.from(x as IArguments)[0] === "consent");
    const gtmAt = layer.findIndex((x) => isPlainObject(x) && x.event === "gtm.js");
    expect(consentAt).toBe(0);
    expect(gtmAt).toBeGreaterThan(consentAt);
  });

  it("compra vai também como e-commerce do dataLayer, só com GTM", () => {
    initGoogleTag(["AW-1234"], { measurement: true, media: false, marketing: true });
    trackPurchase({ id: "pay-a", amountCents: 1000 });
    expect(objects().some((o) => o.event === "purchase")).toBe(false);
    delete w.dataLayer;
    delete w.gtag;

    initGoogleTag([], { measurement: true, media: false, marketing: true }, "GTM-W4KMWRR6");
    trackPurchase({ id: "pay-b", amountCents: 6520 });
    expect(objects().slice(-2)).toEqual([
      { ecommerce: null },
      { event: "purchase", ecommerce: { transaction_id: "pay-b", value: 65.2, currency: "BRL" } },
    ]);
  });
});

describe("dados do comprador (conversões otimizadas, 2026-12-15)", () => {
  const userData = { sha256_email_address: "a".repeat(64), sha256_phone_number: "b".repeat(64) };
  const purchaseOf = () => objects().find((o) => o.event === "purchase");

  it("com Publicidade aceita, os hashes vão junto da compra", () => {
    initGoogleTag([], { measurement: true, media: false, marketing: true }, "GTM-W4KMWRR6");
    trackPurchase({ id: "ec-1", amountCents: 1000, userData });
    expect(purchaseOf()?.user_data).toEqual(userData);
  });

  it("só com Medição aceita, a compra vai SEM os dados", () => {
    initGoogleTag([], { measurement: true, media: false, marketing: false }, "GTM-W4KMWRR6");
    trackPurchase({ id: "ec-2", amountCents: 1000, userData });
    expect(purchaseOf()).toBeDefined();
    expect(purchaseOf()?.user_data).toBeUndefined();
  });

  it("retirou a Publicidade depois: para de mandar", () => {
    initGoogleTag([], { measurement: true, media: false, marketing: true }, "GTM-W4KMWRR6");
    updateGoogleConsent({ measurement: true, media: false, marketing: false });
    trackPurchase({ id: "ec-3", amountCents: 1000, userData });
    expect(purchaseOf()?.user_data).toBeUndefined();
  });

  it("compra que esperou o init mantém os dados", () => {
    trackPurchase({ id: "ec-4", amountCents: 1000, userData });
    initGoogleTag([], { measurement: true, media: false, marketing: true }, "GTM-W4KMWRR6");
    expect(purchaseOf()?.user_data).toEqual(userData);
  });

  it("sem GTM, `set user_data` sai antes do evento", () => {
    initGoogleTag(["AW-1234"], { measurement: true, media: false, marketing: true });
    trackPurchase({ id: "ec-5", amountCents: 1000, userData });
    const at = calls().findIndex((c) => c[0] === "set" && c[1] === "user_data");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(calls().findIndex((c) => c[0] === "event"));
  });
});

describe("compra antes do Google pronto", () => {
  it("tela do pagamento aberta já aprovada: o purchase espera o init e sai uma vez", () => {
    trackPurchase({ id: "pay-cedo", amountCents: 3990 });
    trackPurchase({ id: "pay-cedo", amountCents: 3990 });
    expect(w.dataLayer).toBeUndefined();

    initGoogleTag([], { measurement: true, media: false, marketing: true }, "GTM-P2RKWV2G");
    const purchases = objects().filter((o) => o.event === "purchase");
    expect(purchases).toEqual([
      { event: "purchase", ecommerce: { transaction_id: "pay-cedo", value: 39.9, currency: "BRL" } },
    ]);
  });

  it("com GTM, a compra vai só pela camada de dados (sem gtag event purchase/conversion)", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_ADS_PURCHASE", "AW-16966090420/KmBjCMmhn8gdELT9h5o_");
    initGoogleTag([], { measurement: true, media: false, marketing: true }, "GTM-P2RKWV2G");
    trackPurchase({ id: "pay-gtm", amountCents: 1000 });
    expect(calls().some((args) => args[0] === "event")).toBe(false);
    expect(objects().filter((o) => o.event === "purchase")).toHaveLength(1);
    vi.unstubAllEnvs();
  });
});

describe("googleTagIds", () => {
  it("aceita AW-/G- e descarta o resto (o ID vai para a URL do script)", () => {
    expect(googleTagIds(" aw-123456789 , G-ABC123XYZ, x\"><script>, ")).toEqual(["AW-123456789", "G-ABC123XYZ"]);
    expect(googleTagIds(undefined)).toEqual([]);
  });
});

describe("purchaseConversion", () => {
  it("só no formato AW-id/rótulo", () => {
    expect(purchaseConversion("AW-123456789/AbC_d-9")).toBe("AW-123456789/AbC_d-9");
    expect(purchaseConversion("AW-123456789")).toBeNull();
    expect(purchaseConversion("")).toBeNull();
  });
});

describe("consentModeOf", () => {
  it("Publicidade liga os três sinais de anúncio; Medição liga o analytics", () => {
    expect(consentModeOf({ measurement: true, media: false, marketing: false })).toEqual({
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    expect(consentModeOf({ measurement: false, media: false, marketing: true })).toMatchObject({
      analytics_storage: "denied",
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
    });
  });
});

describe("initGoogleTag / trackPurchase", () => {
  it("consentimento padrão vem ANTES da configuração dos IDs", () => {
    initGoogleTag(["AW-1234", "G-ABCD"], { measurement: true, media: false, marketing: false });
    const list = calls();
    expect(list[0][0]).toBe("consent");
    expect(list[0][1]).toBe("default");
    expect(list.findIndex((c) => c[0] === "config")).toBeGreaterThan(0);
    expect(list.filter((c) => c[0] === "config").map((c) => c[1])).toEqual(["AW-1234", "G-ABCD"]);
    expect(list).toContainEqual(["set", "ads_data_redaction", true]);
  });

  it("retirar o consentimento manda update negado", () => {
    initGoogleTag(["G-ABCD"], { measurement: true, media: false, marketing: true });
    updateGoogleConsent({ measurement: false, media: false, marketing: false });
    const update = calls().find((c) => c[0] === "consent" && c[1] === "update");
    expect(update?.[2]).toMatchObject({ analytics_storage: "denied", ad_storage: "denied" });
  });

  it("sem gtag carregado (sem consentimento), a compra não vai a lugar nenhum", () => {
    trackPurchase({ id: "pay-x", amountCents: 1000 });
    expect(w.dataLayer).toBeUndefined();
  });

  it("compra vai uma vez só por pagamento, em reais", () => {
    initGoogleTag(["G-ABCD"], { measurement: true, media: false, marketing: true });
    trackPurchase({ id: "pay-1", amountCents: 6520 });
    trackPurchase({ id: "pay-1", amountCents: 6520 });
    const purchases = calls().filter((c) => c[0] === "event" && c[1] === "purchase");
    expect(purchases).toEqual([["event", "purchase", { transaction_id: "pay-1", value: 65.2, currency: "BRL" }]]);
  });
});
