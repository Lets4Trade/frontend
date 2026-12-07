import { describe, expect, it } from "vitest";
import { cartLineCents, cartOrderAddonLines } from "./lineCents";

describe("cartLineCents — adicional do pedido todo (2026-12-07)", () => {
  const cart = [
    {
      unitPriceCents: 5000,
      quantity: 2,
      orderAddons: [
        { label: "Prioridade", kind: "PERCENT" as const, value: 10 },
        { label: "Stream", kind: "FIXED" as const, value: 1000 },
      ],
    },
    { unitPriceCents: 2490, quantity: 1 },
  ];

  it("soma o adicional na linha do serviço, sobre o carrinho inteiro (mesma conta do backend)", () => {
    // Base 124,90 → 10% = 12,49; Stream 10,00 uma vez, mesmo com 2 unidades.
    expect(cartLineCents(cart)).toEqual([10000 + 1249 + 1000, 2490]);
  });

  it("as linhas para mostrar no carrinho", () => {
    expect(cartOrderAddonLines(cart)).toEqual([
      [
        { label: "Prioridade (10% do pedido)", cents: 1249 },
        { label: "Stream (pedido)", cents: 1000 },
      ],
      [],
    ]);
  });

  it("carrinho sem esse adicional = unitário × unidades, como antes", () => {
    expect(cartLineCents([{ unitPriceCents: 3.5, quantity: 3 }])).toEqual([10]);
  });
});
