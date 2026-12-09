import { apiGet } from "@/lib/serverApi";
import { apiQuery, type DashboardQuery, type DashboardSummary, type SalesPage } from "./types";

/**
 * Leituras do dashboard a partir do SERVIDOR (cookie httpOnly reencaminhado
 * pelo `serverApi`). Falha vira `null` — a tela mostra o aviso em vez de zeros,
 * que seriam lidos como "não vendi nada".
 */
export async function getDashboardSummary(query: DashboardQuery): Promise<DashboardSummary | null> {
  const result = await apiGet<DashboardSummary>(`/admin/dashboard/summary?${apiQuery(query)}`);
  return result.ok && Array.isArray(result.data?.series) ? result.data : null;
}

export async function getSales(query: DashboardQuery): Promise<SalesPage | null> {
  const result = await apiGet<SalesPage>(`/admin/dashboard/sales?${apiQuery(query, true)}`);
  return result.ok && Array.isArray(result.data?.items) ? result.data : null;
}
