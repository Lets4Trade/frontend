import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OFFLINE, type SupportPresence } from "./presenceTypes";

const sockets: { handlers: Record<string, (arg?: unknown) => void>; disconnect: ReturnType<typeof vi.fn> }[] = [];
const io = vi.fn(() => {
  const handlers: Record<string, (arg?: unknown) => void> = {};
  const socket = {
    handlers,
    on: (name: string, fn: (arg?: unknown) => void) => {
      handlers[name] = fn;
    },
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  sockets.push(socket);
  return socket;
});
vi.mock("socket.io-client", () => ({ io }));

const ANA: SupportPresence = { online: true, total: 1, attendants: [{ name: "Ana", avatarUrl: null }] };
let visibility = "visible";

async function load() {
  vi.resetModules();
  return (await import("./usePresence")).usePresence;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const setVisibility = (value: string) =>
  act(async () => {
    visibility = value;
    document.dispatchEvent(new Event("visibilitychange"));
  });

describe("usePresence pelo WebSocket (2026-12-23)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.test/api/v1");
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility as DocumentVisibilityState);
    visibility = "visible";
    sockets.length = 0;
    io.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("começa com o status do servidor e troca quando o canal avisa; dois leitores = uma conexão", async () => {
    const usePresence = await load();
    const a = renderHook(() => usePresence(OFFLINE));
    const b = renderHook(() => usePresence(OFFLINE));
    expect(io).not.toHaveBeenCalled();
    await wait(2_000);
    expect(io).toHaveBeenCalledTimes(1);
    expect(io).toHaveBeenCalledWith("https://api.test/ws/presence", expect.objectContaining({ forceNew: true, reconnectionDelayMax: 60_000 }));

    act(() => sockets[0].handlers.presenca(ANA));
    expect(a.result.current).toEqual(ANA);
    expect(b.result.current).toEqual(ANA);
  });

  it("status do servidor (cache de 30 s) não passa por cima do ao vivo; sem conexão, volta a valer", async () => {
    const usePresence = await load();
    const { result, rerender } = renderHook(({ initial }) => usePresence(initial), { initialProps: { initial: OFFLINE } });
    await wait(2_000);
    act(() => sockets[0].handlers.presenca(ANA));
    rerender({ initial: { ...OFFLINE } });
    expect(result.current).toEqual(ANA);

    act(() => sockets[0].handlers.disconnect());
    expect(result.current).toEqual(ANA);
    rerender({ initial: { ...OFFLINE } });
    expect(result.current).toEqual(OFFLINE);
  });

  it("aba no fundo fecha depois de 1 min e reabre na volta; troca rápida não derruba", async () => {
    const usePresence = await load();
    renderHook(() => usePresence(OFFLINE));
    await wait(2_000);
    await setVisibility("hidden");
    await wait(10_000);
    await setVisibility("visible");
    await wait(0);
    expect(sockets[0].disconnect).not.toHaveBeenCalled();
    expect(io).toHaveBeenCalledTimes(1);

    await setVisibility("hidden");
    await wait(60_000);
    expect(sockets[0].disconnect).toHaveBeenCalledTimes(1);
    await setVisibility("visible");
    await wait(0);
    expect(io).toHaveBeenCalledTimes(2);
  });

  it("desligado (painel, checkout) não conecta; sair da página fecha", async () => {
    const usePresence = await load();
    const off = renderHook(() => usePresence(ANA, false));
    await wait(5_000);
    expect(io).not.toHaveBeenCalled();
    expect(off.result.current).toEqual(ANA);

    const on = renderHook(() => usePresence(ANA));
    await wait(2_000);
    on.unmount();
    await wait(1_000);
    expect(sockets[0].disconnect).toHaveBeenCalledTimes(1);
  });
});
