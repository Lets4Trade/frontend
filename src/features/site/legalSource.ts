import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { publicApiGet } from "@/lib/publicApi";

/**
 * De onde vem o texto dos documentos legais.
 *
 * ── Painel primeiro, arquivo como reserva (2026-12-07) ───────────────────
 * Pedido do usuário: poder alterar Termos e Política sem deploy. O texto em
 * vigor é a última versão salva em Configurações → Termos e privacidade (API
 * pública `/legal-documents/:doc`). Enquanto nada foi salvo — ou se a API não
 * responder — vale o arquivo de `public/docs/` (o texto de 2026-11-18), para a
 * página nunca ficar sem documento.
 *
 * Cache: uma hora, com a etiqueta `LEGAL_TAG`; o salvar do painel limpa na
 * hora (`updateTag`), então a mudança aparece no próximo acesso.
 */

export type LegalKind = "termos" | "privacidade";

export const LEGAL_TAG = "legal-documents";

export const LEGAL_DOCS: Record<LegalKind, { file: string; title: string; href: string }> = {
  termos: { file: "Termo de Uso.txt", title: "Termos de Uso", href: "/termos" },
  privacidade: { file: "Politica de Privacidade.txt", title: "Política de Privacidade", href: "/politica-de-privacidade" },
};

export type LegalSource = {
  body: string;
  /** "painel" = versão salva no painel; "arquivo" = o de `public/docs/`. */
  origin: "painel" | "arquivo";
  updatedAt: string | null;
};

const fileCache = new Map<LegalKind, Promise<string | null>>();

/** O arquivo de `public/docs/` (o padrão que o Next rastreia no build `standalone`). */
export function readLegalFile(kind: LegalKind): Promise<string | null> {
  const read = () =>
    readFile(join(process.cwd(), "public", "docs", LEGAL_DOCS[kind].file), "utf8").catch(() => null);
  // Em desenvolvimento relê sempre; em produção o arquivo só muda com deploy.
  if (process.env.NODE_ENV !== "production") return read();
  let pending = fileCache.get(kind);
  if (!pending) {
    pending = read();
    fileCache.set(kind, pending);
  }
  return pending;
}

export async function loadLegalSource(kind: LegalKind): Promise<LegalSource | null> {
  const saved = await publicApiGet<{ body?: unknown; updatedAt?: unknown }>(`/legal-documents/${kind}`, {
    revalidate: 3600,
    tags: [LEGAL_TAG],
  });
  if (saved && typeof saved.body === "string" && saved.body.trim()) {
    return {
      body: saved.body,
      origin: "painel",
      updatedAt: typeof saved.updatedAt === "string" ? saved.updatedAt : null,
    };
  }
  const file = await readLegalFile(kind);
  return file ? { body: file, origin: "arquivo", updatedAt: null } : null;
}
