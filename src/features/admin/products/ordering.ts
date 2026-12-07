import { apiGet } from "@/lib/serverApi";

/**
 * A aba inteira (jogo + aba) na ordem da vitrine, para "Organizar ordem"
 * (2026-09-24). Espelha `ProductsService.listForOrdering` no backend.
 */
export type OrderableProduct = {
  id: string;
  name: string;
  priceCents: number;
  imageUrl?: string | null;
  /** Ausente em API antiga — a grade da Central (`productGrid`) cai no rótulo. */
  serverId?: string | null;
  serverLabel?: string | null;
  /** "Editar preços" (2026-11-04). Ausente em API antiga = sem categoria. */
  categoryId?: string | null;
  /** Categorias extras (2026-11-04): o filtro de categoria também as olha. */
  extraCategoryIds?: string[];
  /** Já tem posição manual. Os outros estão, por enquanto, em ordem A–Z. */
  ordered: boolean;
  /** Oculto do site (2026-11-17). Ausente = visível. */
  hidden?: boolean;
  /** "Consulte aqui" (2026-12-07). Ausente = com preço. */
  consultOnly?: boolean;
  /** Quantidade mínima por compra (2026-11-26). Ausente = 1. */
  minUnits?: number;
  /** Desconto do pacote em % (2026-11-30). Ausente = 0. */
  discountPercent?: number;
};

export type ProductOrdering =
  | {
      ok: true;
      items: OrderableProduct[];
      truncated: boolean;
      /**
       * Ordem PRÓPRIA de cada categoria/subcategoria (2026-11-18): id da
       * categoria → ids na ordem gravada para ela. Sem chave = nunca organizada.
       */
      categoryOrders: Record<string, string[]>;
    }
  | { ok: false };

export async function getProductOrdering(
  gameId: string,
  /** Aba do jogo (contrato `game-tabs.md`). */
  tabId: string,
): Promise<ProductOrdering> {
  const params = new URLSearchParams({ gameId, tabId });
  const result = await apiGet<{
    items: OrderableProduct[];
    truncated?: boolean;
    categoryOrders?: Record<string, string[]>;
  }>(`/admin/products/order?${params.toString()}`);
  if (!result.ok) return { ok: false };
  return {
    ok: true,
    items: result.data.items ?? [],
    truncated: Boolean(result.data.truncated),
    // API antiga não manda: nenhuma categoria organizada.
    categoryOrders: result.data.categoryOrders ?? {},
  };
}

/** Produto desativado (lixeira) de uma aba. Espelha `ProductsService.listInactive`. */
export type InactiveProduct = {
  id: string;
  name: string;
  priceCents: number;
  serverId: string | null;
  serverLabel: string | null;
};

/** `null` = a leitura falhou (não é "nenhum desativado"). */
export async function getInactiveProducts(
  gameId: string,
  tabId: string,
): Promise<{ items: InactiveProduct[]; truncated: boolean } | null> {
  const params = new URLSearchParams({ gameId, tabId });
  const result = await apiGet<{ items: InactiveProduct[]; truncated?: boolean }>(
    `/admin/products/inactive?${params.toString()}`,
  );
  if (!result.ok) return null;
  return { items: result.data.items ?? [], truncated: Boolean(result.data.truncated) };
}
