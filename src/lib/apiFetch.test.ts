// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DIRECT = "https://api.exemplo.com/api/v1";
const TUNNEL = "https://origem.exemplo.com/api/v1";
const fetchMock = vi.fn();
const ok = () => new Response("{}", { status: 200 });
const networkError = (code: string) => new TypeError("fetch failed", { cause: { code } });
const urls = () => fetchMock.mock.calls.map(([url]) => url);

async function load(tunnel = `${TUNNEL}/`) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_API_URL", DIRECT);
  vi.stubEnv("API_TUNNEL_URL", tunnel);
  return (await import("./apiFetch")).apiFetch;
}

describe("apiFetch: túnel com o endereço direto de reserva (2026-12-29)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock.mockReset());
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sem túnel configurado, só o endereço direto", async () => {
    fetchMock.mockResolvedValue(ok());
    await (await load(""))("/games", {});
    expect(urls()).toEqual([`${DIRECT}/games`]);
  });

  it("produção usa o túnel sem variável nenhuma; variável vazia desliga; no navegador, nunca", async () => {
    const production = "https://api.lets4trade.com.br/api/v1";
    const loadProduction = async (tunnel?: string) => {
      vi.resetModules();
      vi.unstubAllEnvs();
      vi.stubEnv("NEXT_PUBLIC_API_URL", production);
      vi.stubEnv("API_TUNNEL_URL", tunnel);
      fetchMock.mockReset().mockResolvedValue(ok());
      await (await import("./apiFetch")).apiFetch("/games", {});
      return urls();
    };
    expect(await loadProduction()).toEqual(["https://origem.lets4trade.com.br/api/v1/games"]);
    expect(await loadProduction("")).toEqual([`${production}/games`]);
    vi.stubGlobal("window", {});
    expect(await loadProduction()).toEqual([`${production}/games`]);
  });

  it("com o túnel de pé, só o túnel; erro do BACKEND não é falha do túnel", async () => {
    const apiFetch = await load();
    for (const status of [200, 401, 403, 404, 409, 500]) {
      fetchMock.mockReset().mockResolvedValue(new Response("{}", { status }));
      expect((await apiFetch("/x", { method: "POST" })).status).toBe(status);
      expect(urls()).toEqual([`${TUNNEL}/x`]);
    }
  });

  it.each(["ECONNRESET", "UND_ERR_SOCKET", "ENOTFOUND"])("leitura: %s usa o direto", async (code) => {
    fetchMock.mockRejectedValueOnce(networkError(code)).mockResolvedValueOnce(ok());
    await (await load())("/games", {});
    expect(urls()).toEqual([`${TUNNEL}/games`, `${DIRECT}/games`]);
  });

  it.each([502, 504, 522, 530])("leitura: HTTP %i do gateway usa o direto", async (status) => {
    fetchMock.mockResolvedValueOnce(new Response("", { status })).mockResolvedValueOnce(ok());
    expect((await (await load())("/games", {})).status).toBe(200);
  });

  it("escrita: repete só quando é certo que não chegou ao backend", async () => {
    const apiFetch = await load();
    const post = { method: "POST", body: "{}" };
    const neverArrived = [
      () => Promise.reject(networkError("UND_ERR_CONNECT_TIMEOUT")),
      () => Promise.resolve(new Response("", { status: 530 })),
      () => Promise.resolve(new Response("{}", { status: 403, headers: { "x-tunnel-denied": "1" } })),
      () => Promise.resolve(new Response("", { status: 403, headers: { "cf-mitigated": "challenge" } })),
    ];
    for (const first of neverArrived) {
      fetchMock.mockReset().mockImplementationOnce(first).mockResolvedValueOnce(ok());
      expect((await apiFetch("/orders", post)).status).toBe(200);
      expect(urls()).toEqual([`${TUNNEL}/orders`, `${DIRECT}/orders`]);
    }
  });

  it("escrita: na dúvida NÃO repete (evita pedido em dobro)", async () => {
    const apiFetch = await load();
    fetchMock.mockRejectedValueOnce(networkError("ECONNRESET"));
    await expect(apiFetch("/orders", { method: "POST" })).rejects.toThrow();
    expect(urls()).toHaveLength(1);
    fetchMock.mockReset().mockResolvedValueOnce(new Response("", { status: 502 }));
    expect((await apiFetch("/orders", { method: "POST" })).status).toBe(502);
    expect(urls()).toHaveLength(1);
  });

  it("prazo esgotado não abre segunda tentativa", async () => {
    const signal = AbortSignal.abort();
    fetchMock.mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect((await load())("/games", { signal })).rejects.toThrow();
    expect(urls()).toHaveLength(1);
  });
});
