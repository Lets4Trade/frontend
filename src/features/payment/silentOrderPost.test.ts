import { afterEach, describe, expect, it, vi } from "vitest";

import { tokenizeCard } from "./silentOrderPost";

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
});
