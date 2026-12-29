// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
const ok = () => new Response(JSON.stringify({ data: { slug: "pathofexile2" } }), { status: 200 });
const status = (code: number) => new Response("{}", { status: code });

async function load() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.exemplo.com/api/v1");
  return import("./publicApi");
}

describe("publicApi: falha não é 'não existe' (2026-12-29)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchMock.mockReset());
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("404 é null, sem nova tentativa", async () => {
    fetchMock.mockResolvedValue(status(404));
    const { publicApiGetOrThrow } = await load();
    await expect(publicApiGetOrThrow("/games/x")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falha passageira se recupera na segunda tentativa", async () => {
    fetchMock.mockResolvedValueOnce(status(429)).mockResolvedValueOnce(ok());
    const { publicApiGetOrThrow } = await load();
    const result = publicApiGetOrThrow("/games/pathofexile2");
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ slug: "pathofexile2" });
  });

  it.each([429, 500, 502])("HTTP %i nas duas tentativas lança e registra o motivo", async (code) => {
    fetchMock.mockImplementation(async () => status(code));
    const { publicApiGetOrThrow } = await load();
    const result = expect(publicApiGetOrThrow("/games/x")).rejects.toThrow(`HTTP ${code}`);
    await vi.runAllTimersAsync();
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`HTTP ${code}`));
  });

  it("publicApiGet continua devolvendo null na falha", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const { publicApiGet } = await load();
    await expect(publicApiGet("/games/x")).resolves.toBeNull();
  });
});
