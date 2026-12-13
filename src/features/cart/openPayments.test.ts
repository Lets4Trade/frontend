import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetOpenPayment, readOpenPayments, rememberOpenPayment, withoutPaidLines } from "./openPayments";

/** Carrinho fica até pagar (2026-12-13). */

const line = (id: string, quantity: number) => ({ id, quantity, name: id });

describe("withoutPaidLines", () => {
  it("tira só o que foi pago; o que entrou depois fica", () => {
    const cart = [line("a", 2), line("b", 1), line("novo", 3)];
    expect(withoutPaidLines(cart, [{ id: "a", quantity: 2 }, { id: "b", quantity: 1 }])).toEqual([line("novo", 3)]);
  });

  it("linha com mais unidades do que as pagas fica com a diferença", () => {
    expect(withoutPaidLines([line("a", 5)], [{ id: "a", quantity: 2 }])).toEqual([line("a", 3)]);
  });

  it("linha paga que a pessoa já tirou do carrinho é ignorada", () => {
    expect(withoutPaidLines([line("b", 1)], [{ id: "a", quantity: 2 }])).toEqual([line("b", 1)]);
  });
});

describe("pagamentos em aberto (localStorage)", () => {
  beforeEach(() => window.localStorage.clear());

  it("lembra, troca o mesmo id e esquece", () => {
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    rememberOpenPayment({ id: "p1", expiresAt, lines: [{ id: "a", quantity: 1 }] });
    rememberOpenPayment({ id: "p1", expiresAt, lines: [{ id: "a", quantity: 2 }] });
    rememberOpenPayment({ id: "p2", expiresAt, lines: [] });
    expect(readOpenPayments().map((record) => [record.id, record.lines[0]?.quantity])).toEqual([
      ["p1", 2],
      ["p2", undefined],
    ]);
    forgetOpenPayment("p1");
    expect(readOpenPayments().map((record) => record.id)).toEqual(["p2"]);
  });

  it("vencido há mais de 6 h sai sem consulta; recém-vencido ainda é conferido", () => {
    const now = Date.now();
    rememberOpenPayment({ id: "velho", expiresAt: new Date(now - 7 * 60 * 60_000).toISOString(), lines: [] });
    rememberOpenPayment({ id: "recente", expiresAt: new Date(now - 10 * 60_000).toISOString(), lines: [] });
    expect(readOpenPayments(now).map((record) => record.id)).toEqual(["recente"]);
  });

  it("armazenamento corrompido não derruba nada", () => {
    window.localStorage.setItem("l4t:open-payments", "{quebrado");
    expect(readOpenPayments()).toEqual([]);
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("cheio");
    });
    expect(() => rememberOpenPayment({ id: "x", expiresAt: "", lines: [] })).not.toThrow();
  });
});
