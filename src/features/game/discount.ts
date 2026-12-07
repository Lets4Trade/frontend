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
 * Preço cheio em centavo inteiro → arredonda para o centavo mais próximo, como
 * sempre foi (o card mostra "R$ 9,49", não "R$ 9,4905"). Preço com fração de
 * centavo (2026-11-09, até 4 casas em reais) → mantém essa precisão: arredondar
 * R$ 0,035 para o centavo apagaria o próprio motivo da fração.
 *
 * Preço cheio ABAIXO de R$ 1 (2026-12-07, Orbe Divino a R$ 0,19 com 2% não
 * descontava nada): o desconto de um centavo barato é fração de centavo
 * (0,19 × 2% = 0,0038), e arredondar a unidade para o centavo apagava o
 * desconto inteiro — 269 unidades saíam pelo preço cheio. Ali vale a mesma
 * precisão da fração (o total do pedido arredonda para baixo no fim).
 */
export function discountedCents(listCents: number, percent: number): number {
  if (!(percent > 0)) return listCents;
  if (Number.isInteger(listCents)) {
    if (listCents >= 100) return Math.max(1, Math.round((listCents * (100 - percent)) / 100));
    // Abaixo de R$ 1: centavos × (100 − %) já é inteiro em centésimos de centavo.
    // Nunca abaixo de 1 centavo (uma unidade não pode custar R$ 0,00).
    return Math.max(1, (listCents * (100 - percent)) / 100);
  }
  const points = Math.round(listCents * 100);
  return Math.max(1, Math.round((points * (100 - percent)) / 100)) / 100;
}

/** Percentual válido vindo da API (inteiro de 1 a 90) ou `undefined`. */
export function readDiscountPercent(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_DISCOUNT_PERCENT
    ? value
    : undefined;
}
