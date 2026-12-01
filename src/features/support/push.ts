"use client";

import { fetchWithSession } from "@/lib/browserSession";

/**
 * Avisos do chat no navegador do CLIENTE (2026-12-01, pedido do usuário: "push
 * pelo navegador, inclusive no celular").
 *
 * Dois modos, escolhidos sozinhos:
 *
 *   - `push`: Web Push com service worker (`public/sw.js`). Chega com o site
 *     FECHADO e é o único que funciona no celular. Precisa de `PushManager` e
 *     da chave do servidor (`VAPID_*` no backend).
 *   - `page`: o aviso antigo (`new Notification` com a aba aberta em segundo
 *     plano). Fica para navegador sem push ou servidor sem chave.
 *
 * iPhone/iPad: o Safari só tem `PushManager` com o site ADICIONADO À TELA DE
 * INÍCIO (iOS 16.4+). Fora disso o estado é `ios-install` e a tela ensina.
 *
 * O estado vive num store do módulo (todas as instâncias do botão concordam) e
 * é recalculado de forma assíncrona: inscrição e chave do servidor não são
 * síncronas.
 */

export type NotifyState = "loading" | "unsupported" | "ios-install" | "blocked" | "off" | "on";
export type NotifyMode = "push" | "page";

const OFF_KEY = "l4t:avisos-chat";
const SYNCED_KEY = "l4t:push-sync";
const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";
const HEADERS = { "content-type": "application/json", accept: "application/json", "x-pt-surface": "client" };

let state: NotifyState = "loading";
let mode: NotifyMode = "page";
const listeners = new Set<() => void>();

export function subscribeNotify(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const readNotifyState = () => state;
export const serverNotifyState = (): NotifyState => "loading";

/** O aviso DA PÁGINA deve aparecer? Não quando o push está ligado — o worker cuida. */
export function pageNotificationsOn(): boolean {
  return state === "on" && mode === "page";
}

function set(next: NotifyState, nextMode: NotifyMode = mode) {
  state = next;
  mode = nextMode;
  listeners.forEach((listener) => listener());
}

// ───────────────────────────── ambiente ─────────────────────────────

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPad no iPadOS 13+ se apresenta como Mac com tela de toque.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function canPush(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function userTurnedOff(): boolean {
  try {
    return window.localStorage.getItem(OFF_KEY) === "off";
  } catch {
    return false;
  }
}

function rememberOff(off: boolean) {
  try {
    if (off) window.localStorage.setItem(OFF_KEY, "off");
    else window.localStorage.removeItem(OFF_KEY);
  } catch {
    // Sem localStorage: vale só a permissão/inscrição.
  }
}

// ───────────────────────────── servidor ─────────────────────────────

let keyPromise: Promise<string | null> | null = null;

/** Chave VAPID do servidor; `null` = push desligado lá. Uma busca por carga. */
function serverKey(): Promise<string | null> {
  if (API_URL === "") return Promise.resolve(null);
  keyPromise ??= fetchWithSession(`${API_URL}/push/public-key`, { headers: HEADERS })
    .then(async (response) => {
      if (!response.ok) return null;
      const body = (await response.json()) as { data?: { publicKey?: string | null } };
      return body.data?.publicKey ?? null;
    })
    .catch(() => {
      keyPromise = null; // falha de rede não fixa "desligado" para sempre
      return null;
    });
  return keyPromise;
}

async function post(path: string, body: unknown): Promise<boolean> {
  try {
    const response = await fetchWithSession(`${API_URL}/push/${path}`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function sendSubscription(subscription: PushSubscription): Promise<boolean> {
  const json = subscription.toJSON();
  return post("subscriptions", {
    endpoint: subscription.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
  });
}

// ───────────────────────────── inscrição ─────────────────────────────

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true; // navegador não informa: confia
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

/** Inscrição válida para a chave atual (troca a antiga se a chave mudou). */
async function ensureSubscription(publicKey: string): Promise<PushSubscription> {
  const reg = await registration();
  const key = keyBytes(publicKey);
  const existing = await reg.pushManager.getSubscription();
  if (existing && sameKey(existing, key)) return existing;
  if (existing) await existing.unsubscribe().catch(() => undefined);
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

// ───────────────────────────── API da tela ─────────────────────────────

/**
 * Recalcula o estado. Com `sync`, também confere a inscrição com o servidor uma
 * vez por sessão do navegador (conta trocada, inscrição renovada pelo navegador)
 * e refaz a inscrição sumida — com a permissão já dada, não precisa de clique.
 */
export async function refreshNotify({ sync = false } = {}): Promise<void> {
  if (typeof window === "undefined") return;

  if (!("Notification" in window) || !canPush()) {
    if (isIos() && !isStandalone()) return set("ios-install", "push");
    if (!("Notification" in window)) return set("unsupported", "page");
    return set(pageState(), "page");
  }

  const publicKey = await serverKey();
  if (!publicKey) return set(pageState(), "page");
  if (Notification.permission === "denied") return set("blocked", "push");
  if (Notification.permission !== "granted" || userTurnedOff()) return set("off", "push");

  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    let subscription = reg ? await reg.pushManager.getSubscription() : null;
    if (!subscription && sync) subscription = await ensureSubscription(publicKey);
    if (!subscription) return set("off", "push");

    if (sync && !alreadySynced(subscription.endpoint)) {
      if (await sendSubscription(subscription)) markSynced(subscription.endpoint);
    }
    set("on", "push");
  } catch {
    set("off", "push");
  }
}

function pageState(): NotifyState {
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted" || userTurnedOff()) return "off";
  return "on";
}

function alreadySynced(endpoint: string): boolean {
  try {
    return window.sessionStorage.getItem(SYNCED_KEY) === endpoint;
  } catch {
    return false;
  }
}
function markSynced(endpoint: string | null) {
  try {
    if (endpoint) window.sessionStorage.setItem(SYNCED_KEY, endpoint);
    else window.sessionStorage.removeItem(SYNCED_KEY);
  } catch {
    // sem sessionStorage: confere de novo na próxima carga, sem prejuízo
  }
}

/**
 * Liga os avisos. Chamar DIRETO do clique: o Safari só aceita o pedido de
 * permissão dentro do gesto, por isso ele vem antes de qualquer `await` de rede.
 * Devolve uma mensagem de erro para a tela, ou `null`.
 */
export async function enableNotify(): Promise<string | null> {
  const permission =
    Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") {
    await refreshNotify();
    return permission === "denied" ? "O navegador bloqueou os avisos. Libere nas configurações do site." : null;
  }
  rememberOff(false);

  const publicKey = canPush() ? await serverKey() : null;
  if (publicKey) {
    try {
      const subscription = await ensureSubscription(publicKey);
      if (!(await sendSubscription(subscription))) {
        await refreshNotify();
        return "Não deu para ligar os avisos agora. Tente de novo.";
      }
      markSynced(subscription.endpoint);
    } catch {
      await refreshNotify();
      // Brave vem com o push do Google DESLIGADO: o `subscribe` falha com
      // "push service error". A pessoa liga numa opção de privacidade.
      if ((navigator as Navigator & { brave?: unknown }).brave) {
        return "No Brave, ative “Usar os serviços do Google para mensagens push” em Configurações → Privacidade e segurança, e tente de novo.";
      }
      return "Este navegador não aceitou os avisos.";
    }
  }
  await refreshNotify();
  return null;
}

/**
 * Ao SAIR da conta: tira o aparelho e deixa DESLIGADO — quem entrar depois
 * neste navegador liga de novo se quiser (a permissão do navegador continua,
 * então sem isso a próxima conta seria inscrita sozinha).
 */
export async function signOutNotify(): Promise<void> {
  rememberOff(true);
  await forgetThisDevice();
}

/** Desliga NESTE navegador: some do servidor e cancela a inscrição. */
export async function disableNotify(): Promise<void> {
  rememberOff(true);
  await forgetThisDevice();
  await refreshNotify();
}

/**
 * Tira este aparelho do push — também ao SAIR da conta: senão o próximo a usar
 * o navegador receberia as respostas da conta anterior. Melhor esforço, com
 * teto de tempo: nunca segura o logout.
 */
export async function forgetThisDevice(): Promise<void> {
  if (typeof window === "undefined" || !canPush()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const subscription = reg ? await reg.pushManager.getSubscription() : null;
    if (!subscription) return;
    await Promise.race([
      post("subscriptions/remove", { endpoint: subscription.endpoint }),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
    await subscription.unsubscribe().catch(() => undefined);
    markSynced(null);
  } catch {
    // sem worker/inscrição: nada a desfazer
  }
}
