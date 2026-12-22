import { cartSummary, snapQuantity } from "@/features/game/configurator";
import { isPriceCents, maxUnitsOf, pricingSchema, quote, type Pricing } from "@/features/pricing/quote";
import { sameCart } from "./cartMerge";
import { cartLineId } from "./lineId";
import type { CartItem } from "./store";

/**
 * Carrinho com o preço de AGORA (2026-12-22, pedido do usuário: "se eu alterar
 * o preço no admin, tem que alterar no carrinho também").
 *
 * O carrinho guarda uma prévia do momento em que o item entrou; quem cobra é o
 * backend, com o catálogo. Sem reler, o cliente via um valor e pagava outro — ou
 * travava, quando a opção, a quantidade mínima ou o próprio item mudavam.
 *
 * Módulo PURO: a conta é a mesma `quote` da página do produto.
 */

/** Produto como `POST /cart/prices` devolve. Sem `pricing` = catálogo (preço × unidades). */
export type CurrentProduct = {
  id: string;
  name: string;
  priceCents: number;
  minUnits: number;
  pricing: Pricing | null;
};

export type CartChange = {
  /** Produto + servidor: a mesma linha não vira dois avisos. */
  key: string;
  name: string;
} & (
  | { kind: "price"; from: number; to: number }
  | { kind: "addons" }
  | { kind: "quantity" }
  | { kind: "unavailable" }
  | { kind: "options" }
);

/** Lê a resposta. Formato inesperado = `null`: nunca apagar linha por resposta ruim. */
export function readCurrentProducts(raw: unknown): CurrentProduct[] | null {
  if (!Array.isArray(raw)) return null;
  const products: CurrentProduct[] = [];
  for (const value of raw) {
    const item = (value ?? {}) as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.name !== "string" || !isPriceCents(item.priceCents)) return null;
    let pricing: Pricing | null = null;
    if (item.pricing !== null && item.pricing !== undefined) {
      const parsed = pricingSchema.safeParse(item.pricing);
      if (!parsed.success) return null;
      pricing = parsed.data;
    }
    const minUnits = Number.isSafeInteger(item.minUnits) ? Math.max(1, item.minUnits as number) : 1;
    products.push({ id: item.id, name: item.name, priceCents: item.priceCents, minUnits, pricing });
  }
  return products;
}

/**
 * As linhas com o preço atual e o que mudou. `asked` são os ids consultados:
 * linha que entrou no carrinho durante a consulta não está neles e fica como
 * está. Sem nenhuma mudança, devolve o MESMO array (não regrava o carrinho).
 */
export function applyCurrentPrices(
  items: CartItem[],
  products: readonly CurrentProduct[],
  asked: ReadonlySet<string>,
): { items: CartItem[]; changes: CartChange[] } {
  const byId = new Map(products.map((product) => [product.id, product]));
  const changes: CartChange[] = [];
  const next: CartItem[] = [];

  for (const line of items) {
    if (!asked.has(line.productId)) {
      next.push(line);
      continue;
    }
    const about = { key: `${line.productId}::${line.platform}`, name: line.name };
    const product = byId.get(line.productId);
    if (!product) {
      changes.push({ ...about, kind: "unavailable" });
      continue;
    }
    const updated = product.pricing ? quotedLine(line, product, product.pricing) : catalogLine(line, product);
    if (!updated) {
      changes.push({ ...about, kind: "options" });
      continue;
    }

    const quantityChanged =
      updated.quantity !== line.quantity ||
      (line.selection?.quantity !== undefined && updated.selection?.quantity !== line.selection.quantity);
    if (quantityChanged) changes.push({ ...about, kind: "quantity" });
    else if (updated.unitPriceCents !== line.unitPriceCents)
      changes.push({ ...about, kind: "price", from: line.unitPriceCents, to: updated.unitPriceCents });
    else if (!sameCart(updated.orderAddons ?? [], line.orderAddons ?? [])) changes.push({ ...about, kind: "addons" });

    // Duas linhas podem chegar à mesma escolha (quantidade ajustada): fica uma.
    if (next.some((other) => other.id === updated.id)) continue;
    next.push(sameCart(updated, line) ? line : updated);
  }

  const same = next.length === items.length && next.every((line, index) => line === items[index]);
  return { items: same ? items : next, changes };
}

/** Só o que não depende do preço: identidade, arte, servidor, quando entrou. */
function identity(line: CartItem, product: CurrentProduct) {
  return {
    productId: line.productId,
    gameSlug: line.gameSlug,
    name: product.name,
    image: line.image,
    gameLogo: line.gameLogo,
    platform: line.platform,
    serverSlug: line.serverSlug,
    addedAt: line.addedAt,
  };
}

function catalogLine(line: CartItem, product: CurrentProduct): CartItem {
  return {
    ...identity(line, product),
    id: cartLineId(line.productId, line.platform),
    unitPriceCents: product.priceCents,
    quantity: Math.max(line.quantity, product.minUnits),
    ...(product.minUnits > 1 ? { minUnits: product.minUnits } : {}),
  };
}

/** `null` = a escolha guardada não existe mais na regra de hoje. */
function quotedLine(line: CartItem, product: CurrentProduct, pricing: Pricing): CartItem | null {
  const wanted = line.selection ?? {};
  const result = quote(
    product.priceCents,
    pricing,
    // Mínimo, máximo ou passo mudou: a quantidade válida mais próxima, avisada.
    pricing.mode === "QUANTITY" && wanted.quantity !== undefined
      ? { ...wanted, quantity: snapQuantity(pricing, wanted.quantity) }
      : wanted,
  );
  if (!result.ok) return null;
  const maxUnits = maxUnitsOf(pricing);
  return {
    ...identity(line, product),
    id: cartLineId(line.productId, line.platform, result.selection),
    unitPriceCents: result.totalCents,
    quantity: Math.min(line.quantity, maxUnits),
    selection: result.selection,
    summary: cartSummary(pricing, result),
    hours: result.hours,
    ...(result.orderAddons ? { orderAddons: result.orderAddons } : {}),
    ...(pricing.mode === "QUANTITY" ? { pricing, basePriceCents: product.priceCents } : {}),
    ...(maxUnits > 1 ? { maxUnits } : {}),
  };
}
