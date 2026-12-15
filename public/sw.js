/**
 * Service worker do push do chat (2026-12-01, pedido do usuário: resposta da
 * equipe chega com o site fechado, inclusive no celular).
 *
 * Só faz duas coisas: mostrar a notificação e, no toque, abrir a conversa. Não
 * intercepta requisição nenhuma (sem `fetch`): o site continua igual com ou sem
 * ele.
 *
 * Com uma aba do site À VISTA não mostra: lá o card e o som do `ReplyAlerts` já
 * avisaram. Exceção: Safari (Mac/iPhone) — push que não vira notificação pode
 * fazer o Safari cancelar a inscrição, então nele sempre mostra (o `tag` faz a
 * mesma conversa substituir a anterior em vez de empilhar).
 */

const FALLBACK_TITLE = "Nova mensagem da equipe";
// O ícone do painel (2026-12-15) — trocar lá troca aqui (`features/site/siteIcon.ts`).
const ICON = "/favicon/192.png";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function isSafari() {
  const ua = self.navigator.userAgent;
  return /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Android|Edg/.test(ua);
}

/** Só caminho da PRÓPRIA origem — o payload nunca leva o usuário para fora. */
function safeUrl(path) {
  try {
    const url = new URL(path || "/", self.location.origin);
    return url.origin === self.location.origin ? url.href : self.location.origin + "/";
  } catch {
    return self.location.origin + "/";
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  event.waitUntil(
    (async () => {
      if (!isSafari()) {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        if (windows.some((client) => client.visibilityState === "visible")) return;
      }
      await self.registration.showNotification(data.title || FALLBACK_TITLE, {
        body: data.body || "",
        tag: data.tag || "chat",
        renotify: true,
        icon: ICON,
        data: { url: safeUrl(data.url) },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = safeUrl(event.notification.data && event.notification.data.url);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (existing) {
        try {
          const focused = await existing.focus();
          await (focused || existing).navigate(target);
          return;
        } catch {
          // Aba que o worker não controla não aceita `navigate`: abre outra.
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
