"use server";

import { canAccess } from "@/features/admin/permissions";
import { getSessionRole } from "@/features/auth/session";
import { getSales } from "./data";
import { PARAM, brtToday, parseDashboardQuery, type SalesPage } from "./types";

/**
 * Página/filtro da LISTA de vendas sem recarregar o dashboard inteiro
 * (2026-12-09, "tá meio lagado"): trocar de página ou de Pix/Cartão era uma
 * navegação, e cada navegação refazia o resumo e redesenhava os 4 gráficos.
 *
 * Segunda porta (a primeira é o `@Roles('ADMIN')` do backend). A entrada vem
 * do navegador: passa pela MESMA validação da URL antes de virar consulta.
 */
export async function loadSalesAction(input: {
  from?: unknown;
  to?: unknown;
  method?: unknown;
  status?: unknown;
  page?: unknown;
}): Promise<SalesPage | null> {
  if (!canAccess(await getSessionRole(), "dashboard")) return null;
  const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 20) : "");
  const query = parseDashboardQuery(
    {
      [PARAM.from]: text(input?.from),
      [PARAM.to]: text(input?.to),
      [PARAM.method]: text(input?.method),
      [PARAM.status]: text(input?.status),
      [PARAM.page]: typeof input?.page === "number" ? String(input.page) : text(input?.page),
    },
    brtToday(),
  );
  return getSales(query);
}
