import { describe, expect, it } from "vitest";
import { buildHref, parseCatalogQuery, scopePageToQuery, serverHref, tabForServer, tabShowsOnServer } from "./catalog";
import { tabHrefWithServer, tabsFromApi } from "./storefrontTabs";
import type { GamePage } from "./types";

/** Abas por servidor (2026-11-17): MOEDAS em todos, BOOSTING só em "temp". */
function makePage(): GamePage {
  const tabs = tabsFromApi("d4", [
    { slug: "moedas", label: "MOEDAS", layout: "CATALOG" },
    { slug: "boosting", label: "BOOSTING", layout: "PACKAGES", serverSlugs: ["temp"] },
    { slug: "carry", label: "CARRY", layout: "PACKAGES", serverSlugs: ["sc", "temp"] },
  ]);
  return {
    slug: "d4",
    name: "Diablo",
    tabs,
    activeTabId: "moedas",
    servers: { label: "Servidor", items: [{ slug: "sc", label: "SC" }, { slug: "hc", label: "HC" }, { slug: "temp", label: "Temp" }] },
    categories: { label: "Categoria", items: [] },
  } as unknown as GamePage;
}

describe("abas por servidor (2026-11-17)", () => {
  const page = makePage();

  it("tabShowsOnServer: sem lista = todos", () => {
    expect(tabShowsOnServer({}, "hc")).toBe(true);
    expect(tabShowsOnServer({ serverSlugs: ["temp"] }, "hc")).toBe(false);
    expect(tabShowsOnServer({ serverSlugs: ["temp"] }, "temp")).toBe(true);
  });

  it("o SERVIDOR manda (2026-11-30): aba que não aparece nele cai na primeira aba dele", () => {
    expect(parseCatalogQuery({ aba: "boosting", servidor: "sc" }, page)).toMatchObject({ server: "sc", tab: "moedas" });
    expect(parseCatalogQuery({ aba: "carry", servidor: "temp" }, page)).toMatchObject({ server: "temp", tab: "carry" });
  });

  it("link de aba restrita sem servidor abre nela, no primeiro servidor dela", () => {
    expect(parseCatalogQuery({ aba: "boosting" }, page)).toMatchObject({ server: "temp", tab: "boosting" });
  });

  it("link da aba abre a mesma aba no mesmo servidor, com ou sem ?servidor= (2026-12-15)", () => {
    for (const server of page.servers.items) {
      for (const tab of page.tabs.filter((item) => tabShowsOnServer(item, server.slug))) {
        const href = tabHrefWithServer(tab, server.slug, page.servers.items);
        const params = Object.fromEntries(new URL(href, "https://x.test").searchParams);
        expect(parseCatalogQuery(params, page)).toMatchObject({ tab: tab.id, server: server.slug });
      }
    }
  });

  it("tabForServer: mantém a aba se ela aparece; senão a primeira do servidor", () => {
    expect(tabForServer(page.tabs, "carry", "sc")).toBe("carry");
    expect(tabForServer(page.tabs, "boosting", "hc")).toBe("moedas");
  });

  it("sem ?aba=, mas com servidor: a padrão é a primeira aba daquele servidor", () => {
    expect(parseCatalogQuery({ servidor: "temp" }, page).tab).toBe("moedas");
  });

  it("recorte: fileira só com as abas do servidor; TODOS os servidores, com a aba de destino", () => {
    const hc = parseCatalogQuery({ aba: "moedas", servidor: "hc" }, page);
    const scopedHc = scopePageToQuery(page, hc);
    expect(scopedHc.tabs.map((tab) => tab.id)).toEqual(["moedas"]);
    expect(scopedHc.servers.items.map((server) => server.slug)).toEqual(["sc", "hc", "temp"]);
    expect(scopedHc.servers.items.every((server) => !server.switchTab)).toBe(true);

    const carry = parseCatalogQuery({ aba: "carry", servidor: "sc" }, page);
    const scopedCarry = scopePageToQuery(page, carry);
    expect(scopedCarry.tabs.map((tab) => tab.id)).toEqual(["moedas", "carry"]);
    expect(scopedCarry.servers.items.map((server) => [server.slug, server.switchTab])).toEqual([
      ["sc", undefined],
      ["hc", "moedas"],
      ["temp", undefined],
    ]);
  });

  it("serverHref: troca a aba (e limpa a categoria) só quando a aberta não existe no servidor", () => {
    const query = { ...parseCatalogQuery({ aba: "carry", servidor: "sc" }, page), categories: ["armas"] };
    const [sc, hc] = scopePageToQuery(page, query).servers.items;
    expect(serverHref("d4", query, hc)).toBe(buildHref("d4", query, { server: "hc", tab: "moedas", categories: [] }));
    expect(serverHref("d4", query, sc)).toBe(buildHref("d4", query, { server: "sc" }));
  });

  it("dado da API: slug fora do formato é descartado", () => {
    const [tab] = tabsFromApi("d4", [{ slug: "x", label: "X", layout: "CATALOG", serverSlugs: ["ok", "<b>", 3] }]);
    expect(tab.serverSlugs).toEqual(["ok"]);
  });
});
