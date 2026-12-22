import { describe, expect, it } from "vitest";
import type { Pricing } from "@/features/pricing/quote";
import { applyCurrentPrices, readCurrentProducts, type CurrentProduct } from "./cartPrices";
import { cartLineId } from "./lineId";
import type { CartItem } from "./store";

const catalog = (over: Partial<CartItem> = {}): CartItem => ({
  id: "p1::SC",
  productId: "p1",
  gameSlug: "d4",
  name: "Orbe",
  platform: "SC",
  unitPriceCents: 100,
  quantity: 2,
  addedAt: "2026-12-22",
  ...over,
});
const product = (over: Partial<CurrentProduct> = {}): CurrentProduct => ({
  id: "p1", name: "Orbe", priceCents: 100, minUnits: 1, pricing: null, ...over,
});
const run = (items: CartItem[], products: CurrentProduct[]) =>
  applyCurrentPrices(items, products, new Set(items.map((item) => item.productId)));

const fixed = (price: number, id = "vip"): Pricing => ({ mode: "FIXED", addons: [{ id, label: "VIP", kind: "FIXED", value: price }] }) as Pricing;
const service = catalog({
  id: cartLineId("p1", "SC", { addonIds: ["vip"] }), unitPriceCents: 150, quantity: 1, selection: { addonIds: ["vip"] },
});

describe("applyCurrentPrices", () => {
  it("nada mudou: mesmo array, sem aviso", () => {
    const items = [catalog()];
    const result = run(items, [product()]);
    expect(result.items).toBe(items);
    expect(result.changes).toEqual([]);
  });

  it("preço novo no catálogo, inclusive de grátis para pago", () => {
    expect(run([catalog()], [product({ priceCents: 203.7 })])).toMatchObject({
      items: [{ unitPriceCents: 203.7, quantity: 2, id: "p1::SC" }],
      changes: [{ kind: "price", from: 100, to: 203.7 }],
    });
    expect(run([catalog({ unitPriceCents: 0 })], [product()]).items[0].unitPriceCents).toBe(100);
  });

  it("mínimo novo sobe a quantidade", () => {
    const result = run([catalog()], [product({ minUnits: 10 })]);
    expect(result.items[0]).toMatchObject({ quantity: 10, minUnits: 10 });
    expect(result.changes[0].kind).toBe("quantity");
  });

  it("fora da venda sai; linha que entrou durante a consulta fica", () => {
    const late = catalog({ id: "p2::SC", productId: "p2" });
    const result = applyCurrentPrices([catalog(), late], [], new Set(["p1"]));
    expect(result.items).toEqual([late]);
    expect(result.changes).toMatchObject([{ kind: "unavailable" }]);
  });

  it("serviço: refaz a conta com o adicional de hoje", () => {
    const result = run([service], [product({ pricing: fixed(80) })]);
    expect(result.items[0]).toMatchObject({ unitPriceCents: 180, id: service.id, selection: { addonIds: ["vip"] } });
    expect(result.changes).toMatchObject([{ kind: "price", from: 150, to: 180 }]);
  });

  it("serviço: a opção escolhida não existe mais → sai, avisado", () => {
    const result = run([service], [product({ pricing: fixed(50, "outro") })]);
    expect(result.items).toEqual([]);
    expect(result.changes[0].kind).toBe("options");
  });

  it("quantidade (gold): preço novo e mínimo novo", () => {
    const pricing = { mode: "QUANTITY", unitLabel: "Gold", min: 5, max: 100, step: 5 } as Pricing;
    const gold = catalog({ id: cartLineId("p1", "SC", { quantity: 2 }), unitPriceCents: 200, quantity: 1, selection: { quantity: 2 } });
    const result = run([gold], [product({ pricing })]);
    expect(result.items[0]).toMatchObject({ selection: { quantity: 5 }, unitPriceCents: 500, basePriceCents: 100 });
    expect(result.changes[0].kind).toBe("quantity");
  });
});

describe("readCurrentProducts", () => {
  it("resposta estranha vira null, e não carrinho vazio", () => {
    expect(readCurrentProducts(undefined)).toBeNull();
    expect(readCurrentProducts([{ id: "p1", name: "x" }])).toBeNull();
    expect(readCurrentProducts([{ id: "p1", name: "x", priceCents: 1, pricing: { mode: "?" } }])).toBeNull();
    expect(readCurrentProducts([])).toEqual([]);
  });
});
