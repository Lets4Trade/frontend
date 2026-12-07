/** Documentos legais editáveis no painel (2026-12-07). Tipos e regras puras. */

export const LEGAL_KINDS = ["termos", "privacidade"] as const;
export type LegalDocKind = (typeof LEGAL_KINDS)[number];

/** O mesmo teto do backend (`MAX_LEGAL_BODY`). */
export const MAX_LEGAL_BODY = 100_000;

export type LegalVersionSummary = { id: string; authorName: string | null; createdAt: string };
export type LegalVersion = LegalVersionSummary & { body: string };

export function isLegalKind(value: unknown): value is LegalDocKind {
  return typeof value === "string" && (LEGAL_KINDS as readonly string[]).includes(value);
}

/** Igual ao DTO do backend: CRLF → "\n", BOM fora, pontas aparadas. */
export function normalizeLegalBody(value: string): string {
  return value.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
}
