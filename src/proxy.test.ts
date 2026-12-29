// @vitest-environment node
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "./proxy";

const runs = (path: string, cookies?: Record<string, string>) =>
  doesProxyMatch({ config, nextConfig: {}, url: `https://loja.test${path}`, cookies });

describe("onde o proxy de sessão roda (2026-12-23)", () => {
  const session = { pt_rt_client: "token" };

  it("anônimo não executa: nem sem cookie, nem com cookie de outra coisa", () => {
    for (const path of ["/", "/path-of-exile-2", "/conta/pedidos"]) {
      expect(runs(path)).toBe(false);
      expect(runs(path, { pt_authed_client: "1", outro: "x" })).toBe(false);
    }
  });

  it("com o cookie de refresh, roda nas páginas", () => {
    for (const path of ["/", "/path-of-exile-2", "/conta/pedidos", "/checkout", "/admin/pedidos"]) {
      expect(runs(path, session)).toBe(true);
    }
  });

  it("arquivo estático fica de fora mesmo com sessão", () => {
    for (const path of ["/images/a.webp", "/icons/cart.svg", "/_next/static/x.js", "/sw.js"]) {
      expect(runs(path, session)).toBe(false);
    }
  });
});
