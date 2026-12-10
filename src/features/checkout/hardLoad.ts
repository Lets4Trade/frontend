import { CHECKOUT_PATH } from "./loginHref";

/**
 * Checkout precisa ser CARREGADO, não só navegado (2026-12-10).
 *
 * A CSP que libera o script do 3DS (Braspag/Cardinal) só existe na resposta
 * do `/checkout` (`next.config.ts`). O navegador fica com a CSP do PRIMEIRO
 * documento: quem sai da home e chega ao checkout por `<Link>`/`router.push`
 * herda a CSP da home, o `BP.Mpi.3ds20.min.js` é bloqueado e o crédito cai
 * em `sdk_error` — venda real perdida assim em 2026-12-10. Liberar o script
 * no site inteiro abriria a superfície de ataque em toda página; preferimos
 * garantir o carregamento completo do checkout.
 */

/** Leva ao checkout com carregamento completo (CSP do checkout). */
export function goToCheckout(): void {
  window.location.assign(CHECKOUT_PATH);
}

/** O documento carregado (não a URL atual da barra) foi o checkout? */
export function loadedAsCheckout(documentUrl: string | undefined): boolean {
  if (!documentUrl) return true; // sem como saber: não arrisca recarregar à toa
  try {
    return new URL(documentUrl).pathname === CHECKOUT_PATH;
  } catch {
    return true;
  }
}

const RELOAD_KEY = "checkout-hard-load";
/** Já recarregou há menos disso = não recarrega de novo (trava contra laço). */
const RELOAD_WINDOW_MS = 10_000;

/**
 * Chegou ao checkout por navegação do cliente? Recarrega UMA vez para valer
 * a CSP do checkout. Devolve `true` quando pediu o recarregamento.
 */
export function ensureCheckoutDocument(): boolean {
  const entry = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
  if (loadedAsCheckout(entry?.name)) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // sessionStorage bloqueado: segue sem a trava (o reload sozinho já resolve)
  }
  window.location.reload();
  return true;
}
