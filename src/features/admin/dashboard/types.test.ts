import { describe, expect, it } from "vitest";
import {
  brtDateTime,
  brtToday,
  bucketLabel,
  buildHref,
  exportHref,
  formatPercent,
  parseDashboardQuery,
  percentChange,
  presets,
  previousPeriod,
} from "./types";

const TODAY = "2026-12-09";

describe("período do dashboard", () => {
  it("hoje é o dia de Brasília, não o de UTC", () => {
    expect(brtToday(new Date("2026-12-10T02:00:00Z"))).toBe("2026-12-09");
  });

  it("sem parâmetros: últimos 30 dias até hoje", () => {
    expect(parseDashboardQuery({}, TODAY)).toEqual({ from: "2026-11-10", to: TODAY, method: "", status: "", page: 1 });
  });

  it("corrige data inválida, futura, invertida ou período maior que um ano", () => {
    expect(parseDashboardQuery({ de: "2026-02-31", ate: "2030-01-01" }, TODAY)).toMatchObject({ from: "2026-11-10", to: TODAY });
    expect(parseDashboardQuery({ de: "2026-12-05", ate: "2026-12-01" }, TODAY)).toMatchObject({ from: "2026-12-01", to: "2026-12-05" });
    expect(parseDashboardQuery({ de: "2020-01-01", ate: TODAY }, TODAY).from).toBe("2025-12-09");
    expect(parseDashboardQuery({ forma: "boleto", situacao: "sumido", pagina: "-3" }, TODAY)).toMatchObject({ method: "", status: "", page: 1 });
    expect(parseDashboardQuery({ situacao: "cancelado" }, TODAY).status).toBe("cancelado");
  });

  it("atalhos: este mês e mês passado atravessando o ano", () => {
    const byKey = Object.fromEntries(presets("2026-01-15").map((p) => [p.key, [p.from, p.to]]));
    expect(byKey.mes).toEqual(["2026-01-01", "2026-01-15"]);
    expect(byKey["mes-passado"]).toEqual(["2025-12-01", "2025-12-31"]);
    expect(byKey["7d"]).toEqual(["2026-01-09", "2026-01-15"]);
  });

  it("período anterior igual ao do backend", () => {
    expect(previousPeriod("2026-12-01", "2026-12-07")).toEqual({ from: "2026-11-24", to: "2026-11-30" });
  });

  it("mudar filtro volta para a página 1 e mantém o período", () => {
    const query = { from: "2026-12-01", to: TODAY, method: "pix" as const, status: "" as const, page: 3 };
    expect(buildHref(query, { method: "cartao" }, "#vendas")).toBe("/admin/dashboard?de=2026-12-01&ate=2026-12-09&forma=cartao#vendas");
    expect(buildHref(query, { page: 4 })).toBe("/admin/dashboard?de=2026-12-01&ate=2026-12-09&forma=pix&pagina=4");
    expect(buildHref(query, { status: "cancelado" })).toBe("/admin/dashboard?de=2026-12-01&ate=2026-12-09&forma=pix&situacao=cancelado");
  });
});

describe("exportação", () => {
  it("segue o filtro da lista (período, forma e situação), nunca a página", () => {
    const query = { from: "2026-12-01", to: "2026-12-09", method: "cartao" as const, status: "" as const, page: 3 };
    expect(exportHref("https://api.x", query, "txt")).toBe(
      "https://api.x/api/v1/admin/dashboard/sales/export?from=2026-12-01&to=2026-12-09&method=cartao&format=txt",
    );
    expect(exportHref("", { ...query, status: "cancelado" }, "csv")).toBe(
      "/api/v1/admin/dashboard/sales/export?from=2026-12-01&to=2026-12-09&method=cartao&status=cancelado&format=csv",
    );
    expect(exportHref("", { ...query, method: "" }, "xlsx")).toBe("/api/v1/admin/dashboard/sales/export?from=2026-12-01&to=2026-12-09&format=xlsx");
  });
});

describe("formatação", () => {
  it("variação sem base anterior não vira infinito", () => {
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(150, 100)).toBe(50);
    expect(formatPercent(-12.345, true)).toBe("−12,3%");
  });

  it("data/hora em Brasília e rótulos do eixo", () => {
    expect(brtDateTime("2026-12-09T01:30:00.000Z")).toEqual(["08/12/2026", "22:30"]);
    expect(bucketLabel("2026-12-01", "month")).toBe("dez/26");
    expect(bucketLabel("2026-12-01", "day")).toBe("01/12");
  });
});
