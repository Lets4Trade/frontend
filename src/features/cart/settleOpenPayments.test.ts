import { beforeEach, describe, expect, it, vi } from "vitest";

/** Pagamento confirmado → só as linhas dele saem do carrinho (2026-12-13). */

const fetchPaymentStatus = vi.fn();
vi.mock("@/features/payment/api", () => ({ fetchPaymentStatus: (id: string) => fetchPaymentStatus(id) }));

const expiresAt = () => new Date(Date.now() + 30 * 60_000).toISOString();

async function setup() {
  vi.resetModules();
  const { useCart } = await import("./store");
  const { rememberOpenPayment, readOpenPayments } = await import("./openPayments");
  const { settleOpenPayment, checkOpenPayments } = await import("./settleOpenPayments");
  useCart.setState({
    items: [
      { id: "a", quantity: 2 } as never,
      { id: "novo", quantity: 1 } as never,
    ],
  });
  rememberOpenPayment({ id: "pix1", expiresAt: expiresAt(), lines: [{ id: "a", quantity: 2 }] });
  return { useCart, readOpenPayments, settleOpenPayment, checkOpenPayments };
}

describe("settleOpenPayment", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    fetchPaymentStatus.mockReset();
  });

  it("PAID: tira as linhas pagas, mantém o item novo e esquece o pagamento", async () => {
    const { useCart, readOpenPayments, settleOpenPayment } = await setup();
    window.sessionStorage.setItem("l4t:pending-payment", JSON.stringify({ id: "pix1", signature: "s", amountCents: 1, expiresAt: expiresAt() }));
    settleOpenPayment({ id: "pix1", status: "PAID" });
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["novo"]);
    expect(readOpenPayments()).toEqual([]);
    expect(window.sessionStorage.getItem("l4t:pending-payment")).toBeNull();
  });

  it("PENDING e FAILED (ainda pagável): carrinho intacto, continua na lista", async () => {
    const { useCart, readOpenPayments, settleOpenPayment } = await setup();
    settleOpenPayment({ id: "pix1", status: "PENDING" });
    settleOpenPayment({ id: "pix1", status: "FAILED" });
    expect(useCart.getState().items).toHaveLength(2);
    expect(readOpenPayments()).toHaveLength(1);
  });

  it("EXPIRED: carrinho intacto e o pagamento é esquecido", async () => {
    const { useCart, readOpenPayments, settleOpenPayment } = await setup();
    settleOpenPayment({ id: "pix1", status: "EXPIRED" });
    expect(useCart.getState().items).toHaveLength(2);
    expect(readOpenPayments()).toEqual([]);
  });

  it("checkOpenPayments: PIX pago no app do banco limpa ao voltar ao site", async () => {
    const { useCart, checkOpenPayments } = await setup();
    fetchPaymentStatus.mockResolvedValue({ ok: true, payment: { id: "pix1", status: "PAID" } });
    await checkOpenPayments();
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["novo"]);
  });

  it("checkOpenPayments: sem sessão (401) não mexe e tenta depois", async () => {
    const { useCart, readOpenPayments, checkOpenPayments } = await setup();
    fetchPaymentStatus.mockResolvedValue({ ok: false, status: 401, message: "" });
    await checkOpenPayments();
    expect(useCart.getState().items).toHaveLength(2);
    expect(readOpenPayments()).toHaveLength(1);
  });
});
