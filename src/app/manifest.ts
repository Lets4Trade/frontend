import type { MetadataRoute } from "next";

/**
 * Manifest do site (2026-12-01). Existe por causa do push do chat: no iPhone, a
 * Apple só entrega notificação de site que foi ADICIONADO À TELA DE INÍCIO, e
 * para isso o site precisa deste arquivo (`display: standalone`). No Android
 * ele também habilita "Instalar app".
 *
 * Cores = fundo preto do site (`viewport.themeColor` no layout). Ícones gerados
 * de `public/icons/icon_logo.png` (o "4" laranja), quadrados e com margem para
 * o recorte redondo do Android (`maskable`).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lets4Trade",
    short_name: "Lets4Trade",
    description: "Gamecoins, itens e serviços para os seus jogos.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    lang: "pt-BR",
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
