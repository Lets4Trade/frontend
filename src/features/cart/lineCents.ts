import { lineTotalCents, orderAddonCharges, type OrderAddon } from "@/features/pricing/quote";

/**
 * Total por linha do carrinho (2026-12-07). Módulo SEM "use client" para o
 * checkout, o texto do pedido e o brinde usarem a mesma conta.
 */
export type PricedLine = { unitPriceCents: number; quantity: number; orderAddons?: readonly OrderAddon[] };

/**
 * O total de CADA linha em centavos, na ordem do carrinho: unitário × unidades
 * e, na linha do serviço que tem, o adicional do PEDIDO TODO (2026-12-07) —
 * que depende das outras linhas, por isso a conta é do carrinho inteiro. A
 * mesma `orderAddonCharges` do backend.
 */
export function cartLineCents(items: readonly PricedLine[]): number[] {
  const own = items.map((line) => lineTotalCents(line.unitPriceCents, line.quantity));
  const charges = orderAddonCharges(items.map((line, index) => ({ cents: own[index], orderAddons: line.orderAddons })));
  return own.map((cents, index) => cents + charges[index].cents);
}

/** As linhas do adicional do pedido todo de cada linha (para mostrar a conta). */
export function cartOrderAddonLines(items: readonly PricedLine[]) {
  const own = items.map((line) => lineTotalCents(line.unitPriceCents, line.quantity));
  return orderAddonCharges(items.map((line, index) => ({ cents: own[index], orderAddons: line.orderAddons }))).map(
    (charge) => charge.lines,
  );
}

