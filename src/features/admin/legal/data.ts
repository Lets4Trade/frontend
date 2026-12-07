import "server-only";
import { apiGet } from "@/lib/serverApi";
import type { LegalDocKind, LegalVersion, LegalVersionSummary } from "./types";

export type LegalOverview = {
  current: LegalVersion | null;
  versions: LegalVersionSummary[];
};

/** Texto em vigor e histórico; `null` = a API não respondeu. */
export async function getLegalOverview(kind: LegalDocKind): Promise<LegalOverview | null> {
  const result = await apiGet<LegalOverview>(`/admin/legal-documents/${kind}`);
  if (!result.ok || !result.data) return null;
  return {
    current: result.data.current ?? null,
    versions: Array.isArray(result.data.versions) ? result.data.versions : [],
  };
}
