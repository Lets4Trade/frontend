import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureCheckoutDocument, loadedAsCheckout } from "./hardLoad";

describe("loadedAsCheckout", () => {
  it("reconhece o documento do checkout, com ou sem query", () => {
    expect(loadedAsCheckout("https://www.lets4trade.com.br/checkout")).toBe(true);
    expect(loadedAsCheckout("https://www.lets4trade.com.br/checkout?cupom=X")).toBe(true);
  });

  it("documento de outra página = chegou por navegação do cliente", () => {
    expect(loadedAsCheckout("https://www.lets4trade.com.br/")).toBe(false);
    expect(loadedAsCheckout("https://www.lets4trade.com.br/login?redirect=%2Fcheckout")).toBe(false);
    expect(loadedAsCheckout("https://www.lets4trade.com.br/checkout-falso")).toBe(false);
  });

  it("sem informação não recarrega à toa", () => {
    expect(loadedAsCheckout(undefined)).toBe(true);
    expect(loadedAsCheckout("lixo")).toBe(true);
  });
});

describe("ensureCheckoutDocument", () => {
  const reload = vi.fn();

  function loadedFrom(url: string) {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: url } as PerformanceEntry]);
  }

  beforeEach(() => {
    sessionStorage.clear();
    reload.mockReset();
    vi.stubGlobal("location", { ...window.location, reload });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("documento do checkout: não recarrega", () => {
    loadedFrom("https://www.lets4trade.com.br/checkout");
    expect(ensureCheckoutDocument()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("veio da home sem recarregar: recarrega uma vez", () => {
    loadedFrom("https://www.lets4trade.com.br/");
    expect(ensureCheckoutDocument()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("trava contra laço: não recarrega de novo logo em seguida", () => {
    loadedFrom("https://www.lets4trade.com.br/");
    ensureCheckoutDocument();
    expect(ensureCheckoutDocument()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
