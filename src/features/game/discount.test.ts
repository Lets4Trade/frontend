import { describe, expect, it } from "vitest";
import { isPriceCents, lineTotalCents } from "@/features/pricing/quote";
import { MAX_DISCOUNT_PERCENT, discountedCents, shownUnitCents } from "./discount";

// Espelho de backend/src/app/products/product-discount.spec.ts.
describe("discountedCents", () => {
  it("o total do pacote é o desconto exato: 50 × R$ 2,10 com 3% = R$ 101,85 (2026-12-16)", () => {
    expect(discountedCents(210, 3)).toBe(203.7);
    expect(discountedCents(210, 2)).toBe(205.8);
    expect(lineTotalCents(discountedCents(210, 3), 50)).toBe(10185);
    expect(lineTotalCents(discountedCents(210, 2), 25)).toBe(5145);
  });

  it("uma unidade a partir de R$ 1 aparece em centavos, como é cobrada", () => {
    expect(discountedCents(999, 5)).toBe(949.05);
    expect(shownUnitCents(discountedCents(999, 5))).toBe(949);
    expect(lineTotalCents(discountedCents(999, 5), 1)).toBe(949);
    expect(shownUnitCents(18.62)).toBe(18.62);
  });

  it("todo preço × percentual é valor que a conta do carrinho aceita e não passa do exato", () => {
    for (let list = 1; list <= 3000; list += 7) {
      for (let percent = 1; percent <= MAX_DISCOUNT_PERCENT; percent++) {
        const unit = discountedCents(list, percent);
        expect(isPriceCents(unit)).toBe(true);
        if (unit > 1) expect(lineTotalCents(unit, 1000)).toBe(list * (100 - percent) * 10);
      }
    }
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
