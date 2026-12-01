import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Avisos do chat no navegador (2026-12-01) — escolha de modo e estado. */

const fetchWithSession = vi.fn();
vi.mock("@/lib/browserSession", () => ({ fetchWithSession: (...args: unknown[]) => fetchWithSession(...args) }));

type Env = {
  ua?: string;
  permission?: NotificationPermission;
  push?: boolean;
  key?: string | null;
  subscription?: { endpoint: string } | null;
};

const UA_ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1";

function setup({ ua = UA_ANDROID, permission = "granted", push = true, key = "BKey", subscription = null }: Env) {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.test/api/v1");
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
  vi.stubGlobal("Notification", Object.assign(vi.fn(), { permission, requestPermission: vi.fn() }));

  const sub = subscription
    ? { ...subscription, toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }), options: {} }
    : null;
  const registration = { pushManager: { getSubscription: vi.fn().mockResolvedValue(sub), subscribe: vi.fn() } };
  if (push) {
    vi.stubGlobal("PushManager", function PushManager() {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: vi.fn().mockResolvedValue(registration) },
    });
  } else {
    // @ts-expect-error remoção para simular navegador sem push
    delete window.PushManager;
    // @ts-expect-error idem
    delete navigator.serviceWorker;
  }

  fetchWithSession.mockImplementation(async (url: string) => {
    if (url.endsWith("/push/public-key")) return new Response(JSON.stringify({ data: { publicKey: key } }));
    return new Response(JSON.stringify({ data: null }));
  });
  return { registration };
}

async function load() {
  vi.resetModules();
  return import("./push");
}

beforeEach(() => {
  fetchWithSession.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("refreshNotify", () => {
  it("Android com inscrição: push ligado e o aviso da página fica de fora", async () => {
    setup({ subscription: { endpoint: "https://fcm.googleapis.com/x" } });
    const push = await load();
    await push.refreshNotify();
    expect(push.readNotifyState()).toBe("on");
    expect(push.pageNotificationsOn()).toBe(false);
  });

  it("permissão dada mas sem inscrição (e sem sync): desligado", async () => {
    setup({ subscription: null });
    const push = await load();
    await push.refreshNotify();
    expect(push.readNotifyState()).toBe("off");
  });

  it("desligado pela pessoa vale mesmo com inscrição", async () => {
    setup({ subscription: { endpoint: "https://fcm.googleapis.com/x" } });
    window.localStorage.setItem("l4t:avisos-chat", "off");
    const push = await load();
    await push.refreshNotify();
    expect(push.readNotifyState()).toBe("off");
  });

  it("bloqueado no navegador", async () => {
    setup({ permission: "denied" });
    const push = await load();
    await push.refreshNotify();
    expect(push.readNotifyState()).toBe("blocked");
  });

  it("servidor sem chave: volta ao aviso da página", async () => {
    setup({ key: null });
    const push = await load();
    await push.refreshNotify();
    expect(push.readNotifyState()).toBe("on");
    expect(push.pageNotificationsOn()).toBe(true);
  });

  it("iPhone fora da Tela de Início: ensina a instalar", async () => {
    setup({ ua: UA_IPHONE, push: false });
    const push = await load();
    await push.refreshNotify();
    expect(push.readNotifyState()).toBe("ios-install");
  });

  it("sync manda a inscrição ao servidor uma vez por sessão", async () => {
    setup({ subscription: { endpoint: "https://fcm.googleapis.com/x" } });
    const push = await load();
    await push.refreshNotify({ sync: true });
    await push.refreshNotify({ sync: true });
    const posts = fetchWithSession.mock.calls.filter(([url]) => String(url).endsWith("/push/subscriptions"));
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toEqual({ endpoint: "https://fcm.googleapis.com/x", p256dh: "p", auth: "a" });
  });
});
