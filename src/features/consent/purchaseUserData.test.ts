import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { normalizeEmail, normalizePhone, purchaseUserData } from "./purchaseUserData";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

describe("purchaseUserData", () => {
  it("e-mail minúsculo, sem espaço; pontos só saem no Gmail", () => {
    expect(normalizeEmail(" Fulano.Silva@Gmail.com ")).toBe("fulanosilva@gmail.com");
    expect(normalizeEmail("fulano.silva@empresa.com.br")).toBe("fulano.silva@empresa.com.br");
    expect(normalizeEmail("sem-arroba")).toBeNull();
    expect(normalizeEmail("")).toBeNull();
  });

  it("telefone em E.164; número duvidoso fica fora", () => {
    expect(normalizePhone("(11) 99999-9999")).toBe("+5511999999999");
    expect(normalizePhone("55 11 99999-9999")).toBe("+5511999999999");
    expect(normalizePhone("+55 11 99999-9999")).toBe("+5511999999999");
    expect(normalizePhone("+351 912 345 678")).toBe("+351912345678");
    expect(normalizePhone("999-9999")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });

  it("só hashes saem; sem e-mail não manda nada", () => {
    expect(purchaseUserData({ email: "A@x.com", whatsapp: "11999999999" })).toEqual({
      sha256_email_address: sha("a@x.com"),
      sha256_phone_number: sha("+5511999999999"),
    });
    expect(purchaseUserData({ email: "a@x.com", whatsapp: "" })).toEqual({ sha256_email_address: sha("a@x.com") });
    expect(purchaseUserData({ email: "", whatsapp: "11999999999" })).toBeNull();
  });
});
