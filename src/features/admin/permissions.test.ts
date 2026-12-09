import { describe, expect, it } from "vitest";
import { canAccess, isPanelRole, panelHome, type PanelArea } from "./permissions";

const AREAS: PanelArea[] = ["content", "blog", "catalog", "orders", "support", "promotions", "users", "logs", "dashboard"];
const allowed = (role: Parameters<typeof canAccess>[0]) => AREAS.filter((area) => canAccess(role, area));

describe("níveis do painel (2026-10-16)", () => {
  it("hierarquia (2026-11-22): cada cargo herda os de baixo", () => {
    expect(allowed("ADMIN")).toEqual(AREAS);
    expect(allowed("EDITOR")).toEqual(["content", "blog", "catalog", "orders", "support"]);
    expect(allowed("SUPPORT")).toEqual(["blog", "orders", "support"]);
  });

  it("REDATOR (2026-10-28): entra no painel, mas só no blog", () => {
    expect(isPanelRole("WRITER")).toBe(true);
    expect(allowed("WRITER")).toEqual(["blog"]);
  });

  it("cliente, sem sessão e papel desconhecido não entram em nada", () => {
    expect(allowed("USER")).toEqual([]);
    expect(allowed(null)).toEqual([]);
    expect(allowed("ROOT" as never)).toEqual([]);
    expect(isPanelRole("USER")).toBe(false);
  });

  it("cada cargo abre o painel na sua primeira tela", () => {
    expect([panelHome("ADMIN"), panelHome("EDITOR"), panelHome("SUPPORT"), panelHome("WRITER")]).toEqual([
      "/admin/pedidos",
      "/admin/paginas",
      "/admin/chats",
      "/admin/blog",
    ]);
  });
});
