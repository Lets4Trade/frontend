import { describe, expect, it } from "vitest";
import { billingSchema, isValidCpf } from "./billing";
import { buyerFields } from "@/features/payment/api";

describe("isValidCpf", () => {
  it.each([
    ["529.982.247-25", true],
    ["52998224725", true],
    ["111.444.777-35", true],
    ["529.982.247-24", false],
    ["111.111.111-11", false],
    ["1234567890", false],
    ["", false],
  ])("%s → %s", (cpf, ok) => {
    expect(isValidCpf(cpf)).toBe(ok);
  });
});

describe("billingSchema", () => {
  const valid = {
    cpf: "529.982.247-25",
    zipCode: "01310-100",
    street: "Avenida Paulista",
    streetNumber: "",
    district: "",
    city: "São Paulo",
    state: "sp",
  };

  it("limpa CPF e CEP e põe a UF em maiúsculas; número e bairro são opcionais", () => {
    expect(billingSchema.parse(valid)).toEqual({ ...valid, cpf: "52998224725", zipCode: "01310100", state: "SP" });
  });

  it("CEP incompleto, sem rua ou cidade e UF errada são recusados", () => {
    const result = billingSchema.safeParse({ ...valid, zipCode: "0131", street: "", city: "", state: "S" });
    expect(result.success).toBe(false);
    expect(Object.keys(result.error!.flatten().fieldErrors).sort()).toEqual(["city", "state", "street", "zipCode"]);
  });
});

describe("buyerFields (dados do comprador vindos do backend)", () => {
  it("só passa bpmpi_* com texto curto", () => {
    expect(
      buyerFields({
        bpmpi_billto_email: "a@b.com",
        bpmpi_cart_1_unitprice: "1490",
        onclick: "x",
        "bpmpi_x\"]": "y",
        bpmpi_number: 5,
        bpmpi_long: "z".repeat(301),
      }),
    ).toEqual({ bpmpi_billto_email: "a@b.com", bpmpi_cart_1_unitprice: "1490" });
    expect(buyerFields(null)).toEqual({});
    expect(buyerFields("x")).toEqual({});
  });
});
