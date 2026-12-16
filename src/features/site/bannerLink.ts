/**
 * Link dos banners (home e páginas de jogos — 2026-12-16, pedido do usuário).
 * Um valor só, e o FORMATO diz o que acontece no clique:
 *   - "/diablo-iv"   → página do site, na mesma aba;
 *   - "https://…"    → link externo, em outra aba.
 * Espelha o `BANNER_LINK` do backend. `//outro.com` não é caminho do site: o
 * navegador o lê como outro domínio.
 */
export const MAX_BANNER_LINK = 500;
const INTERNAL = /^\/(?![/\\])[^\s<>"'`\\]*$/;
const EXTERNAL = /^https:\/\/[^\s<>"'`\\]+$/;

export type BannerLinkKind = "none" | "internal" | "external";

/** Endereços da própria loja: colados em "Página do site", viram só o caminho. */
const OWN_HOST = /^(?:https?:\/\/)?(?:www\.)?lets4trade\.com\.br(?=[/?#]|$)/i;

export function bannerLinkKind(href: string | null | undefined): BannerLinkKind {
  const value = href?.trim() ?? "";
  if (INTERNAL.test(value)) return "internal";
  return EXTERNAL.test(value) ? "external" : "none";
}

/** O que a pessoa digitou → o que é gravado. `null` = sem link. */
export function parseBannerLink(
  kind: BannerLinkKind,
  typed: string,
): { ok: true; href: string | null } | { ok: false; message: string } {
  if (kind === "none") return { ok: true, href: null };
  let value = typed.trim();

  if (kind === "internal") {
    value = value.replace(OWN_HOST, "");
    if (/^https?:/i.test(value)) return { ok: false, message: "Esse endereço é de outro site. Use Link externo." };
    // Só o domínio colado = a home. "diablo-iv" sem barra também vale.
    if (!value.startsWith("/") && !/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `/${value}`;
    if (typed.trim() === "" || value.length > MAX_BANNER_LINK || !INTERNAL.test(value)) {
      return { ok: false, message: "Escreva o caminho da página, por exemplo /diablo-iv." };
    }
    return { ok: true, href: value };
  }

  if (value !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
  if (value.length > MAX_BANNER_LINK || !EXTERNAL.test(value)) {
    return { ok: false, message: "O link externo precisa começar com https://." };
  }
  return { ok: true, href: value };
}
