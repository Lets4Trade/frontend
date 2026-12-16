/**
 * Desconto do PACOTE (2026-10-27): cada produto da aba Moedas já é uma
 * quantidade ("1000 Chaos Orb"), e o admin pode dar um desconto em % a alguns.
 *
 * Quem decide e cobra é o backend (`products/product-discount.ts`): a vitrine
 * já recebe `priceCents` COM o desconto. Este espelho serve só à PRÉVIA do
 * cadastro no painel, que ainda não foi salvo.
 */
export const MAX_DISCOUNT_PERCENT = 90;

/**
 * ESPELHO de `backend/src/app/products/product-discount.ts`. Preço com desconto, em centavos. Nunca chega a zero (pedido de R$ 0 não tem
 * como ser cobrado).
 *
 * A unidade SEMPRE guarda a fração de centavo (até centésimos); quem arredonda
 * é o TOTAL da linha, uma vez só e para baixo (`lineTotalCents`). Arredondar a
 * unidade multiplicava o erro pela quantidade (2026-12-16, relato do usuário):
 * Orbe a R$ 2,10 com 3% é R$ 2,037; virando R$ 2,04, 50 unidades saíam por
 * R$ 102,00 em vez de R$ 101,85. Abaixo de R$ 1 já era assim desde 2026-12-07
 * (R$ 0,19 com 2% não descontava nada).
 *
 * O mínimo é 1 centavo: uma unidade não pode custar R$ 0,00.
 */
export function discountedCents(listCents: number, percent: number): number {
  if (!(percent > 0)) return listCents;
  // Em centésimos de centavo (inteiros), para nunca multiplicar float.
  const points = Math.round(listCents * 100);
  return Math.max(100, Math.round((points * (100 - percent)) / 100)) / 100;
}

/**
 * Uma unidade COM desconto, para mostrar: a partir de R$ 1 corta a fração, que
 * é o que ela custa no checkout ("R$ 9,49", não "R$ 9,4905"). Abaixo de R$ 1 a
 * fração aparece ("R$ 0,1862"). Só para tela; o carrinho guarda o valor exato.
 */
export function shownUnitCents(cents: number): number {
  return cents >= 100 ? Math.floor(cents) : cents;
}

/** Percentual válido vindo da API (inteiro de 1 a 90) ou `undefined`. */
export function readDiscountPercent(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_DISCOUNT_PERCENT
    ? value
    : undefined;
}
