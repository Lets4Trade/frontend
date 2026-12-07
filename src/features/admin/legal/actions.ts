"use server";

import { revalidatePath, updateTag } from "next/cache";
import { getSessionRole } from "@/features/auth/session";
import { LEGAL_DOCS, LEGAL_TAG } from "@/features/site/legalSource";
import { apiGet, apiPost } from "@/lib/serverApi";
import { MAX_LEGAL_BODY, isLegalKind, normalizeLegalBody, type LegalVersion } from "./types";

/**
 * Salvar e consultar versões dos documentos legais (2026-12-07) — só ADMIN.
 * O backend confere tudo de novo (DTO + RolesGuard); aqui é a segunda porta,
 * porque server action é endereço público.
 */

export type LegalActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

const ID = /^[A-Za-z0-9_-]{1,100}$/;

async function guard(): Promise<string | null> {
  const role = await getSessionRole();
  if (role === null) return "Sua sessão expirou. Entre de novo.";
  if (role !== "ADMIN") return "Só o admin altera os termos e a política.";
  return null;
}

export async function saveLegalDocumentAction(
  kind: string,
  rawBody: string,
): Promise<LegalActionResult<LegalVersion & { changed: boolean }>> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };
  if (!isLegalKind(kind)) return { ok: false, message: "Documento inválido." };
  const body = normalizeLegalBody(String(rawBody ?? ""));
  if (body.length < 1 || body.length > MAX_LEGAL_BODY) {
    return { ok: false, message: `O texto tem de 1 a ${MAX_LEGAL_BODY.toLocaleString("pt-BR")} caracteres.` };
  }

  const result = await apiPost<LegalVersion & { changed: boolean }>(`/admin/legal-documents/${kind}`, { body });
  if (!result.ok) return { ok: false, message: result.message ?? "Não foi possível salvar. Tente de novo." };

  // A página pública guarda o texto por uma hora: limpa na hora.
  updateTag(LEGAL_TAG);
  revalidatePath(LEGAL_DOCS[kind].href);
  revalidatePath("/admin/configuracoes/termos-e-privacidade");
  return { ok: true, data: result.data };
}

export async function loadLegalVersionAction(kind: string, id: string): Promise<LegalActionResult<LegalVersion>> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };
  if (!isLegalKind(kind) || typeof id !== "string" || !ID.test(id)) {
    return { ok: false, message: "Versão inválida." };
  }
  const result = await apiGet<LegalVersion>(`/admin/legal-documents/${kind}/versions/${encodeURIComponent(id)}`);
  if (!result.ok) return { ok: false, message: result.message ?? "Não foi possível abrir a versão." };
  if (!result.data) return { ok: false, message: "Não foi possível abrir a versão." };
  return { ok: true, data: result.data };
}
