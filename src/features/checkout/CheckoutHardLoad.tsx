"use client";

import { useEffect } from "react";
import { ensureCheckoutDocument } from "./hardLoad";

/**
 * Rede de segurança do 3DS (2026-12-10): quem chega ao checkout sem
 * carregamento completo (login, cadastro, redirect do servidor, voltar do
 * navegador…) recarrega uma vez, para valer a CSP do checkout. Ver `hardLoad.ts`.
 */
export function CheckoutHardLoad() {
  useEffect(() => {
    ensureCheckoutDocument();
  }, []);
  return null;
}
