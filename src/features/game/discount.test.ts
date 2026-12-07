import { describe, expect, it } from "vitest";
import { discountedCents } from "./discount";

// Espelho de backend/src/app/products/product-discount.spec.ts.
describe("discountedCents", () => {
  it("a partir de R$ 1 arredonda para o centavo", () => {
    expect(discountedCents(936, 5)).toBe(889);
    expect(discountedCents(999, 5)).toBe(949);
  });

  it("abaixo de R$ 1 mantém a fração: 2% de R$ 0,19 não some (2026-12-07)", () => {
    expect(discountedCents(19, 2)).toBe(18.62);
    expect(discountedCents(19, 4)).toBe(18.24);
  });

  it("nunca fica abaixo de 1 centavo", () => {
    expect(discountedCents(1, 90)).toBe(1);
  });

  it("preço com fração segue com a precisão da fração", () => {
    expect(discountedCents(3.5, 10)).toBe(3.15);
  });
});
