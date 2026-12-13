import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 3DS — nova tentativa na mesma página (2026-12-13).
 *
 * O script da Braspag (BP.Mpi.3ds20.min.js) chama `bpmpi_config()` UMA vez, ao
 * carregar, e guarda os callbacks. O fake abaixo faz o mesmo: se a 2ª tentativa
 * dependesse de um `bpmpi_config` novo, ela nunca receberia o resultado.
 */

const tokenTtl = { ms: 20 * 60_000 };
vi.mock("./api", () => ({
  fetchThreeDsToken: vi.fn(async () => ({
    accessToken: "token-mpi",
    environment: "SDB",
    expiresAt: Date.now() + tokenTtl.ms,
    // O que o backend monta do comprador (2026-12-13).
    fields: { bpmpi_billto_contactname: "Fulano de Tal", bpmpi_device_channel: "Browser", bpmpi_cart_1_name: "Item" },
  })),
}));

type Captured = Record<string, (event?: unknown) => void>;
let results: Array<{ kind: "onSuccess" | "onFailure" | "onError" | "closeChallenge"; event?: unknown }> = [];
let scriptLoads = 0;
/** Os campos `bpmpi_*` que estavam na página quando o banco foi chamado. */
let pageFields: Record<string, string> = {};

function installFakeBraspagScript() {
  const original = document.head.appendChild.bind(document.head);
  return vi.spyOn(document.head, "appendChild").mockImplementation(<T extends Node>(node: T): T => {
    const appended = original(node);
    if (node instanceof HTMLScriptElement && node.src.includes("BP.Mpi.3ds20")) {
      scriptLoads += 1;
      // Como o script real: lê a config na carga e nunca mais.
      const captured = window.bpmpi_config!() as Captured;
      window.bpmpi_authenticate = () => {
        pageFields = Object.fromEntries(
          Array.from(document.querySelectorAll<HTMLInputElement>("input[data-three-ds]")).map((input) => [input.className, input.value]),
        );
        const next = results.shift()!;
        if (next.kind === "closeChallenge") {
          // Banco abre a janela (iframe da Cardinal), ela fecha e nada responde.
          const frame = document.createElement("iframe");
          frame.id = "Cardinal-CCA-IFrame";
          setTimeout(() => document.body.appendChild(frame), 0);
          setTimeout(() => frame.remove(), 42_000);
          return;
        }
        setTimeout(() => captured[next.kind](next.event), 0);
      };
      setTimeout(() => node.onload?.(new Event("load")), 0);
    }
    return appended;
  });
}

const params = {
  paymentId: "pay_1",
  amountCents: 10_000,
  card: { number: "4000000000002503", holder: "Fulano de Tal", expiry: "12/30" },
  installments: 1,
};

describe("3DS no crédito — tentativas na mesma página", () => {
  let spy: ReturnType<typeof installFakeBraspagScript>;

  beforeEach(() => {
    vi.resetModules();
    results = [];
    scriptLoads = 0;
    tokenTtl.ms = 20 * 60_000;
    delete window.bpmpi_config;
    delete window.bpmpi_authenticate;
    spy = installFakeBraspagScript();
  });
  afterEach(() => {
    spy.mockRestore();
    vi.useRealTimers();
    document.head.querySelectorAll("script").forEach((script) => script.remove());
  });

  it("manda ao banco os dados do comprador e o endereço de cobrança, e apaga tudo no fim", async () => {
    const { authenticateCredit } = await import("./threeDs");

    results.push({ kind: "onSuccess", event: { Cavv: "cavv-1", Eci: "05" } });
    await authenticateCredit({
      ...params,
      billing: {
        cpf: "52998224725",
        zipCode: "01310100",
        street: "Avenida Paulista",
        streetNumber: "1000",
        district: "Bela Vista",
        city: "São Paulo",
        state: "SP",
      },
    });

    expect(pageFields).toMatchObject({
      bpmpi_billto_contactname: "Fulano de Tal",
      bpmpi_device_channel: "Browser",
      bpmpi_cart_1_name: "Item",
      bpmpi_billto_customerid: "52998224725",
      bpmpi_billto_zipcode: "01310100",
      bpmpi_billto_street1: "Avenida Paulista, 1000",
      bpmpi_billto_street2: "Bela Vista",
      bpmpi_billto_city: "São Paulo",
      bpmpi_billto_state: "SP",
      bpmpi_billto_country: "BR",
      bpmpi_cardnumber: "4000000000002503",
    });
    // O nome do titular não vai mais como "apelido do cartão".
    expect(pageFields).not.toHaveProperty("bpmpi_cardalias");
    expect(document.querySelectorAll("input[data-three-ds]")).toHaveLength(0);
  });

  it("a 2ª tentativa recebe o resultado do banco (script carregado uma vez só)", async () => {
    const { authenticateCredit } = await import("./threeDs");

    results.push({ kind: "onFailure" });
    await expect(authenticateCredit(params)).rejects.toMatchObject({ code: "FAILURE" });

    results.push({ kind: "onSuccess", event: { Cavv: "cavv-2", Eci: "05", Version: "2.2.0", Xid: "", ReferenceId: "ref" } });
    await expect(authenticateCredit(params)).resolves.toMatchObject({ cavv: "cavv-2", eci: "05", version: "2.2.0" });

    results.push({ kind: "onSuccess", event: { Cavv: "cavv-3", Eci: "05" } });
    await expect(authenticateCredit(params)).resolves.toMatchObject({ cavv: "cavv-3" });

    expect(scriptLoads).toBe(1);
  });

  it("resposta atrasada de uma tentativa já encerrada não vaza para a próxima", async () => {
    const { authenticateCredit } = await import("./threeDs");

    results.push({ kind: "onSuccess", event: { Cavv: "cavv-1", Eci: "05" } });
    await expect(authenticateCredit(params)).resolves.toMatchObject({ cavv: "cavv-1" });

    // Sem tentativa em andamento, um callback solto é ignorado (sem erro).
    const captured = window.bpmpi_config!() as Captured;
    expect(() => captured.onSuccess({ Cavv: "solto" })).not.toThrow();
  });

  it("token guardado pelo script venceu: avisa EXPIRED sem chamar o banco", async () => {
    const { authenticateCredit } = await import("./threeDs");
    vi.useFakeTimers({ toFake: ["Date"] });

    // 1ª carga com um token de 5 minutos (o mínimo que o backend antigo garantia).
    tokenTtl.ms = 5 * 60_000;
    results.push({ kind: "onFailure" });
    await expect(authenticateCredit(params)).rejects.toMatchObject({ code: "FAILURE" });

    // Cliente volta 4 minutos depois: o token NOVO vale, mas o script usa o antigo.
    vi.setSystemTime(Date.now() + 4 * 60_000);
    tokenTtl.ms = 20 * 60_000;
    const authenticate = vi.spyOn(window, "bpmpi_authenticate");
    await expect(authenticateCredit(params)).rejects.toMatchObject({ code: "EXPIRED" });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("token ainda com folga: tenta normalmente", async () => {
    const { authenticateCredit } = await import("./threeDs");
    vi.useFakeTimers({ toFake: ["Date"] });

    results.push({ kind: "onFailure" });
    await expect(authenticateCredit(params)).rejects.toMatchObject({ code: "FAILURE" });

    vi.setSystemTime(Date.now() + 10 * 60_000); // sobra 10 de 20 min
    results.push({ kind: "onSuccess", event: { Cavv: "cavv-ok", Eci: "05" } });
    await expect(authenticateCredit(params)).resolves.toMatchObject({ cavv: "cavv-ok" });
  });

  it("Braspag recusou o token (MPI900 401): avisa EXPIRED", async () => {
    const { authenticateCredit } = await import("./threeDs");
    results.push({ kind: "onError", event: { ReturnCode: "MPI900", ReturnMessage: "An error has occurred (401)" } });
    await expect(authenticateCredit(params)).rejects.toMatchObject({ code: "EXPIRED" });
  });

  it("janela do banco fechou sem resposta: FAILURE com detalhe para o log", async () => {
    vi.useFakeTimers();
    const { authenticateCredit, CHALLENGE_CLOSED_DETAIL } = await import("./threeDs");
    results.push({ kind: "closeChallenge" });
    const attempt = authenticateCredit(params);
    const outcome = expect(attempt).rejects.toMatchObject({
      code: "FAILURE",
      detail: `${CHALLENGE_CLOSED_DETAIL} (aberta por 42 s)`,
    });
    await vi.advanceTimersByTimeAsync(42_000 + 15_000 + 100);
    await outcome;
  });
});

describe("billingFields", () => {
  it("rua sem número, sem bairro, UF minúscula e textos longos", async () => {
    const { billingFields } = await import("./threeDs");
    expect(
      billingFields({
        cpf: "529.982.247-25",
        zipCode: "01310-100",
        street: "R".repeat(80),
        streetNumber: "",
        district: "  ",
        city: "C".repeat(70),
        state: "sp",
      }),
    ).toEqual({
      bpmpi_billto_customerid: "52998224725",
      bpmpi_billto_zipcode: "01310100",
      bpmpi_billto_street1: "R".repeat(60),
      bpmpi_billto_city: "C".repeat(50),
      bpmpi_billto_state: "SP",
      bpmpi_billto_country: "BR",
    });
  });
});
