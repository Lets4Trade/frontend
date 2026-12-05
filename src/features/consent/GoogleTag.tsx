"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  configuredTagIds,
  googleTagManagerId,
  initGoogleTag,
  isWhatsappHref,
  trackWhatsappClick,
  updateGoogleConsent,
} from "./gtag";
import { useConsent } from "./useConsent";

const IDS = configuredTagIds();
const GTM_ID = googleTagManagerId();
const CONFIGURED = IDS.length > 0 || GTM_ID !== null;

/**
 * Carrega o Google tag SÓ com consentimento (ver `gtag.ts`). Fora do
 * painel: a equipe navegando no admin não é público de anúncio e sujaria as
 * métricas.
 *
 * Retirou o consentimento depois de carregado: o script fica na página (não há
 * como "descarregar"), mas o `consent update` para tudo como recusado, e o
 * próximo carregamento de página já nem baixa o script.
 */
export function GoogleTag() {
  const consent = useConsent();
  const pathname = usePathname() ?? "/";
  const loaded = useRef(false);

  const choices = consent
    ? { measurement: consent.measurement, media: consent.media, marketing: consent.marketing }
    : null;
  const allowed = !!choices && (choices.measurement || choices.marketing);
  const hidden = pathname.startsWith("/admin") || pathname.startsWith("/previa");

  useEffect(() => {
    if (!CONFIGURED || !choices) return;
    if (!loaded.current) {
      if (!allowed || hidden) return;
      initGoogleTag(IDS, choices, GTM_ID);
      loaded.current = true;
      return;
    }
    updateGoogleConsent(choices);
    // `choices` é derivado de `consent` (mesma referência enquanto o cookie não muda).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consent, allowed, hidden]);

  // Conversão do WhatsApp: um ouvinte só, na captura, para todo link do
  // WhatsApp do site (card "Consulte aqui", bolha de contato, checkout, blocos
  // das páginas) — botão novo já entra sem lembrar de ligar nada. Clique do
  // meio (`auxclick`) também abre o WhatsApp, então também conta.
  useEffect(() => {
    if (!CONFIGURED || hidden) return;
    const onClick = (event: MouseEvent) => {
      if (event.type === "auxclick" && event.button !== 1) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link && isWhatsappHref(link.getAttribute("href"))) trackWhatsappClick();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, [hidden]);

  // Tirar o <Script> da árvore não descarrega nada; `next/script` também não
  // baixa duas vezes o mesmo `id`.
  if (!CONFIGURED || hidden || !allowed) return null;
  return (
    <>
      {IDS.length > 0 && (
        <Script
          id="google-tag"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(IDS[0])}`}
          strategy="afterInteractive"
        />
      )}
      {GTM_ID && (
        <Script
          id="google-tag-manager"
          src={`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(GTM_ID)}`}
          strategy="afterInteractive"
        />
      )}
    </>
  );
}
