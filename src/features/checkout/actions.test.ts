import { beforeEach, describe, expect, it, vi } from "vitest";

const apiPost = vi.fn();
vi.mock("@/lib/serverApi", () => ({ apiPost: (...args: unknown[]) => apiPost(...args) }));

import { checkoutAction, previewCouponAction } from "./actions";

const ok = {
  ok: true,
  data: {
    payment: { id: "pay1", amountCents: 1000, status: "PENDING", expiresAt: "2026-09-28T00:00:00Z" },
    references: ["R1"],
    count: 1,
  },
};

describe("checkoutAction", () => {
  beforeEach(() => {
    apiPost.mockReset();
    apiPost.mockResolvedValue(ok);
  });

  it("espera mais que os 5 s que o backend leva para fechar a cobrança anterior", async () => {
    await checkoutAction([{ productId: "cat", units: 1 }]);
    expect((apiPost.mock.calls[0][2] as { timeoutMs: number }).timeoutMs).toBeGreaterThan(5000);
  });

  it("manda a escolha do serviço (só os campos do schema) e o catálogo sem ela", async () => {
    const result = await checkoutAction(
      [
        { productId: "cat", units: 3 },
        {
          productId: "srv",
          units: 1,
          selection: { levelFrom: 1, levelTo: 50, addonIds: ["prioridade"], price: 1 } as never,
        },
      ],
      0,
    );
    expect(result.ok).toBe(true);
    expect(apiPost).toHaveBeenCalledWith("/orders", {
      items: [
        { productId: "cat", units: 3 },
        { productId: "srv", units: 1, selection: { levelFrom: 1, levelTo: 50, addonIds: ["prioridade"] } },
      ],
      coins: 0,
    }, { timeoutMs: 15_000 });
  });

  it("manda o id da linha do carrinho (2026-12-21); id absurdo só não vai", async () => {
    await checkoutAction([
      { productId: "a", units: 2, lineId: "a::Global" },
      { productId: "b", units: 1, lineId: "x".repeat(301) },
    ]);
    expect(apiPost.mock.calls[0][1].items).toEqual([
      { productId: "a", units: 2, lineId: "a::Global" },
      { productId: "b", units: 1 },
    ]);
  });

  it("backend antigo recusa o lineId: tenta uma vez sem ele", async () => {
    apiPost.mockReset();
    apiPost
      .mockResolvedValueOnce({ ok: false, reason: "error", status: 400, message: "Validation failed" })
      .mockResolvedValueOnce(ok);
    const result = await checkoutAction([{ productId: "a", units: 1, lineId: "a::Global" }]);
    expect(result.ok).toBe(true);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost.mock.calls[1][1].items).toEqual([{ productId: "a", units: 1 }]);
  });

  it("sem lineId, erro de validação não repete", async () => {
    apiPost.mockReset();
    apiPost.mockResolvedValue({ ok: false, reason: "error", status: 400, message: "Validation failed" });
    expect((await checkoutAction([{ productId: "a", units: 1 }])).ok).toBe(false);
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("brinde: a escolha antiga de onde receber NÃO vai mais (por servidor, 2026-11-23)", async () => {
    await checkoutAction([{ productId: "a", units: 1 }, { productId: "b", units: 1 }], 0, ["b", "fora", 7 as never]);
    expect(apiPost).toHaveBeenCalledWith("/orders", {
      items: [
        { productId: "a", units: 1 },
        { productId: "b", units: 1 },
      ],
      coins: 0,
    }, { timeoutMs: 15_000 });
  });

  it("recusa serviço com escolha inválida, sem chamar a API (unidades quem confere é o backend)", async () => {
    expect(await checkoutAction([{ productId: "srv", units: 0, selection: {} }])).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(
      await checkoutAction([{ productId: "srv", units: 1, selection: { quantity: -1 } }]),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(apiPost).not.toHaveBeenCalled();
  });
});

describe("cupom (2026-10-12)", () => {
  beforeEach(() => {
    apiPost.mockReset();
  });

  it("checkout manda o código normalizado; código malformado não vai", async () => {
    apiPost.mockResolvedValue(ok);
    await checkoutAction([{ productId: "a", units: 1 }], 0, [], " dez10 ");
    expect(apiPost.mock.calls[0][1]).toMatchObject({ couponCode: "DEZ10" });
    await checkoutAction([{ productId: "a", units: 1 }], 0, [], "x");
    expect(apiPost.mock.calls[1][1]).not.toHaveProperty("couponCode");
  });

  it("checkout: recusa de cupom no backend vira reason coupon com a mensagem", async () => {
    apiPost.mockResolvedValue({ ok: false, status: 400, reason: "error", message: "Cupom inválido ou expirado." });
    expect(await checkoutAction([{ productId: "a", units: 1 }], 0, [], "DEZ10")).toEqual({
      ok: false,
      reason: "coupon",
      message: "Cupom inválido ou expirado.",
    });
  });

  it("checkout: quantidade mínima recusada vira reason minimum com a mensagem (2026-11-17)", async () => {
    const message = 'Compra mínima de 100 unidades em "Orb". Ajuste a quantidade no carrinho.';
    apiPost.mockResolvedValue({ ok: false, status: 400, reason: "error", message });
    expect(await checkoutAction([{ productId: "a", units: 1 }], 0, [], "")).toEqual({
      ok: false,
      reason: "minimum",
      message,
    });
    // Outro texto do backend não é repassado à tela.
    apiPost.mockResolvedValue({ ok: false, status: 400, reason: "error", message: "<b>qualquer</b>" });
    expect(await checkoutAction([{ productId: "a", units: 1 }], 0, [], "")).toEqual({ ok: false, reason: "error" });
  });

  it("prévia: lê a regra (falso apagado pelo backend = falso) e trata 429 e 401", async () => {
    apiPost.mockResolvedValue({
      ok: true,
      data: { code: "DEZ10", kind: "PERCENT", value: 1000, eligibleProductIds: ["a"], rewardsOnDiscounted: true },
    });
    const res = await previewCouponAction("dez10", [{ productId: "a", units: 2 }]);
    expect(apiPost).toHaveBeenCalledWith("/orders/coupon-preview", { code: "DEZ10", items: [{ productId: "a", units: 2 }] });
    expect(res).toEqual({
      ok: true,
      coupon: {
        code: "DEZ10",
        kind: "PERCENT",
        value: 1000,
        maxDiscountCents: null,
        minSubtotalCents: null,
        allowCoins: false,
        rewardsOnDiscounted: true,
        eligibleProductIds: ["a"],
      },
    });

    apiPost.mockResolvedValue({ ok: false, status: 429, reason: "error" });
    expect(await previewCouponAction("DEZ10", [{ productId: "a", units: 1 }])).toMatchObject({ ok: false, message: /Muitas tentativas/ });
    apiPost.mockResolvedValue({ ok: false, status: 401, reason: "unauthenticated" });
    expect(await previewCouponAction("DEZ10", [{ productId: "a", units: 1 }])).toEqual({ ok: false, reason: "unauthenticated" });
  });
});
