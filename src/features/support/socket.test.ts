import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Reconexão do socket do atendimento (2026-12-13): o servidor derruba a conexão
 * quando o token de acesso vence (~15 min) e o socket.io não reconecta sozinho
 * nesse caso — o chat aberto parava de receber mensagens.
 */

type Handler = (...args: unknown[]) => void;

class FakeSocket {
  connected = false;
  active = false;
  handlers = new Map<string, Handler[]>();
  connect = vi.fn(() => {
    this.active = true;
  });
  disconnect = vi.fn();
  off = vi.fn(() => {
    this.handlers.clear();
  });
  on(event: string, handler: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }
  fire(event: string, ...args: unknown[]) {
    if (event === "connect") {
      this.connected = true;
      this.active = true;
    }
    if (event === "disconnect") {
      this.connected = false;
      // "io server disconnect" desliga o reconectar automático do socket.io.
      this.active = args[0] !== "io server disconnect";
    }
    if (event === "connect_error") {
      this.connected = false;
      this.active = false;
    }
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }
}

const sockets: FakeSocket[] = [];
const refreshSession = vi.fn<() => Promise<boolean>>();

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => {
    const created = new FakeSocket();
    sockets.push(created);
    return created;
  }),
}));
vi.mock("@/lib/browserSession", () => ({ refreshSession: () => refreshSession() }));

async function mountSocket() {
  const { useSupportSocket } = await import("./socket");
  const hook = renderHook(() => useSupportSocket(true));
  const socket = sockets.at(-1)!;
  act(() => socket.fire("connect"));
  return { hook, socket };
}

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

describe("socket do atendimento — reconexão", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.exemplo.test");
    sockets.length = 0;
    refreshSession.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("servidor derrubou (token vencido): renova a sessão e reconecta", async () => {
    refreshSession.mockResolvedValue(true);
    const { hook, socket } = await mountSocket();
    expect(hook.result.current.status).toBe("online");

    act(() => socket.fire("disconnect", "io server disconnect"));
    expect(hook.result.current.status).toBe("offline");
    await flush();

    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(socket.connect).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("reconecta em TODA expiração, não só na primeira", async () => {
    refreshSession.mockResolvedValue(true);
    const { hook, socket } = await mountSocket();

    for (let round = 1; round <= 3; round += 1) {
      act(() => socket.fire("disconnect", "io server disconnect"));
      await flush();
      expect(socket.connect).toHaveBeenCalledTimes(round);
      act(() => socket.fire("connect"));
    }
    hook.unmount();
  });

  it("recusa no handshake: renova uma vez; recusada de novo, para (sessão acabou)", async () => {
    refreshSession.mockResolvedValue(true);
    const { hook, socket } = await mountSocket();

    act(() => socket.fire("disconnect", "io server disconnect"));
    await flush();
    act(() => socket.fire("connect_error", new Error("unauthenticated")));
    await flush();

    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(socket.connect).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("renovação falhou: não reconecta", async () => {
    refreshSession.mockResolvedValue(false);
    const { hook, socket } = await mountSocket();

    act(() => socket.fire("disconnect", "io server disconnect"));
    await flush();

    expect(socket.connect).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("queda de rede: deixa o socket.io reconectar sozinho, sem renovar", async () => {
    const { hook, socket } = await mountSocket();

    act(() => socket.fire("disconnect", "transport close"));
    await flush();

    expect(refreshSession).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("voltar para a aba com o socket parado tenta de novo", async () => {
    refreshSession.mockResolvedValue(false);
    const { hook, socket } = await mountSocket();
    act(() => socket.fire("disconnect", "io server disconnect"));
    await flush();
    expect(socket.connect).not.toHaveBeenCalled();

    refreshSession.mockResolvedValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await flush();

    expect(socket.connect).toHaveBeenCalledTimes(1);
    hook.unmount();
  });
});
