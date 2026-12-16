import { describe, expect, it } from "vitest";
import { bannerLinkKind, parseBannerLink } from "./bannerLink";

describe("bannerLinkKind", () => {
  it("o formato decide: caminho = site, https = externo, resto = sem link", () => {
    expect(bannerLinkKind("/diablo-iv?aba=ouro")).toBe("internal");
    expect(bannerLinkKind("https://discord.gg/x")).toBe("external");
    for (const bad of [null, undefined, "", "//evil.com", "/\\evil.com", "http://x.com", "javascript:alert(1)"]) {
      expect(bannerLinkKind(bad)).toBe("none");
    }
  });
});

describe("parseBannerLink", () => {
  it("página do site: aceita sem barra e o endereço completo da loja colado", () => {
    expect(parseBannerLink("internal", "diablo-iv")).toEqual({ ok: true, href: "/diablo-iv" });
    expect(parseBannerLink("internal", " https://www.lets4trade.com.br/venda?x=1 ")).toEqual({ ok: true, href: "/venda?x=1" });
    expect(parseBannerLink("internal", "https://lets4trade.com.br")).toEqual({ ok: true, href: "/" });
  });

  it("página do site: recusa outro domínio e vazio", () => {
    for (const bad of ["", "https://evil.com", "//evil.com", "javascript:alert(1)", "https://lets4trade.com.br.evil.com"]) {
      expect(parseBannerLink("internal", bad).ok).toBe(false);
    }
  });

  it("externo: completa o https e recusa outros esquemas", () => {
    expect(parseBannerLink("external", "discord.gg/x")).toEqual({ ok: true, href: "https://discord.gg/x" });
    for (const bad of ["", "http://x.com", "javascript:alert(1)"]) expect(parseBannerLink("external", bad).ok).toBe(false);
  });

  it("sem link grava null", () => {
    expect(parseBannerLink("none", "qualquer")).toEqual({ ok: true, href: null });
  });
});
