import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sopErrorDetail, tokenizeCard, tokenizeCardWithRetry } from "./silentOrderPost";

/**
 * Os nomes abaixo são os que o `silentorderpost-1.0.min.js` da Braspag lê de
 * verdade (conferido no script em 2026-12-10). O manual da Cielo escreve
 * "bp-sop-cardcvvc" e "cvvRequired", que o script ignora.
 */
describe("tokenizeCard", () => {
  afterEach(() => {
    delete window.bpSop_silentOrderPost;
    document.head.innerHTML = "";
  });

  it("preenche os campos com as classes que o script lê e manda cvvrequired", async () => {
    let seen: Record<string, string> = {};
    let options: Record<string, unknown> = {};
    window.bpSop_silentOrderPost = (opts) => {
      options = opts;
      seen = Object.fromEntries(
        Array.from(document.querySelectorAll<HTMLInputElement>("input[data-sop]")).map((i) => [i.className, i.value]),
      );
      (opts.onSuccess as (r: unknown) => void)({ PaymentToken: "tok-1" });
    };

    const promise = tokenizeCard({
      accessToken: "abc",
      environment: "production",
      card: { holder: "FULANO", number: "4111111111111111", expiry: "12/30", cvv: "123" },
      tokenize: false,
    });
    document.head.querySelector("script")?.dispatchEvent(new Event("load"));

    await expect(promise).resolves.toEqual({ paymentToken: "tok-1" });
    expect(seen).toEqual({
      "bp-sop-cardtype": "creditCard",
      "bp-sop-cardholdername": "FULANO",
      "bp-sop-cardnumber": "4111111111111111",
      "bp-sop-cardexpirationdate": "12/2030",
      "bp-sop-cardcvv": "123",
    });
    expect(options.cvvrequired).toBe(true);
    expect(options).not.toHaveProperty("cvvRequired");
    // Campos apagados ao terminar: o cartão não fica no DOM.
    expect(document.querySelectorAll("input[data-sop]")).toHaveLength(0);
  });

  it("campo inválido vira mensagem para o cliente", async () => {
    window.bpSop_silentOrderPost = (opts) =>
      (opts.onInvalid as (r: unknown) => void)([{ Field: "SecurityCode", Message: "CVV inválido" }]);

    const promise = tokenizeCard({
      accessToken: "abc",
      environment: "production",
      card: { holder: "FULANO", number: "4111111111111111", expiry: "12/30", cvv: "1" },
      tokenize: false,
    });
    document.head.querySelector("script")?.dispatchEvent(new Event("load"));

    await expect(promise).rejects.toThrow("Confira os dados do cartão: CVV inválido");
    vi.restoreAllMocks();
  });

  it("recusa da Braspag leva o código e o motivo para o log (2026-12-13)", async () => {
    window.bpSop_silentOrderPost = (opts) =>
      (opts.onError as (r: unknown) => void)({ Code: 400, Response: [{ Code: "2", Message: "Invalid AccessToken" }] });

    const promise = tokenizeCard({
      accessToken: "abc",
      environment: "production",
      card: { holder: "FULANO", number: "4111111111111111", expiry: "12/30", cvv: "123" },
      tokenize: false,
    });
    document.head.querySelector("script")?.dispatchEvent(new Event("load"));

    await expect(promise).rejects.toMatchObject({
      message: "Não conseguimos validar o cartão. Tente de novo ou pague com PIX.",
      detail: 'HTTP 400: [{"Code":"2","Message":"Invalid AccessToken"}]',
    });
  });
});

describe("tokenizeCardWithRetry", () => {
  const card = { holder: "FULANO", number: "4111111111111111", expiry: "12/30", cvv: "123" };
  const first = { accessToken: "a1", environment: "production" as const };
  type Options = Record<string, unknown> & { accessToken: string };

  /** Cada item responde a uma tentativa; guarda o AccessToken usado. */
  function braspag(replies: ((options: Options) => void)[]) {
    const tokens: string[] = [];
    window.bpSop_silentOrderPost = (opts) => {
      const options = opts as Options;
      tokens.push(options.accessToken);
      replies[tokens.length - 1](options);
    };
    return tokens;
  }
  const fail = (code: number) => (o: Options) => (o.onError as (r: unknown) => void)({ Code: code, Text: "" });
  const ok = (o: Options) => (o.onSuccess as (r: unknown) => void)({ PaymentToken: "tok" });

  function start(renew: () => Promise<typeof first | null>) {
    const promise = tokenizeCardWithRetry({ access: first, renew, card, tokenize: false });
    promise.catch(() => {});
    document.head.querySelector("script")?.dispatchEvent(new Event("load"));
    return promise;
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete window.bpSop_silentOrderPost;
    document.head.innerHTML = "";
  });

  it("HTTP 0 tenta de novo com outro AccessToken e passa", async () => {
    const tokens = braspag([fail(0), ok]);
    const promise = start(async () => ({ ...first, accessToken: "a2" }));
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toEqual({ paymentToken: "tok" });
    expect(tokens).toEqual(["a1", "a2"]);
    expect(document.querySelectorAll("input[data-sop]")).toHaveLength(0);
  });

  it("desiste na 3ª e diz no log se a Braspag estava alcançável", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const tokens = braspag([fail(0), fail(503), fail(0)]);
    const promise = start(async () => first);
    await vi.runAllTimersAsync();
    await expect(promise).rejects.toMatchObject({
      detail: 'tentativa 3, Braspag inalcançável, HTTP 0: ""',
      message: expect.stringContaining("Nada foi cobrado"),
    });
    expect(tokens).toHaveLength(3);
  });

  it("recusa do dado (400) não repete", async () => {
    const renew = vi.fn();
    const tokens = braspag([fail(400)]);
    const promise = start(renew);
    await vi.runAllTimersAsync();
    await expect(promise).rejects.toMatchObject({ transient: false });
    expect(tokens).toHaveLength(1);
    expect(renew).not.toHaveBeenCalled();
  });

  it("sem novo AccessToken, para", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
    const tokens = braspag([fail(0)]);
    const promise = start(async () => null);
    await vi.runAllTimersAsync();
    await expect(promise).rejects.toMatchObject({ detail: 'tentativa 1, Braspag alcançável, HTTP 0: ""' });
    expect(tokens).toHaveLength(1);
  });
});

describe("sopErrorDetail", () => {
  it("HTTP sem corpo, número longo mascarado e entrada estranha", () => {
    expect(sopErrorDetail({ Code: 0, Text: "" })).toBe('HTTP 0: ""');
    expect(sopErrorDetail({ Code: 400, Response: { Card: "4111111111111111" } })).toBe('HTTP 400: {"Card":"#"}');
    expect(sopErrorDetail(undefined)).toBe("onError undefined");
  });
});
