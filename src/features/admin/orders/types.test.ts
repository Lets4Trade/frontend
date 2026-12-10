import { describe, expect, it } from "vitest";
import { paidCents, paymentShortLabel } from "./types";

describe("paidCents", () => {
  it("itens − Lets Coins − cupom + taxa do cartão (igual ao comprovante)", () => {
    expect(paidCents({ totalPrice: "100.00", discountCents: 1000, couponCents: 500, cardFeeCents: 425 })).toBe(8925);
  });

  it("PIX sem desconto = preço cheio; campos ausentes contam zero", () => {
    expect(paidCents({ totalPrice: "24.90" })).toBe(2490);
  });

  it("desconto maior que o total não fica negativo", () => {
    expect(paidCents({ totalPrice: "10.00", discountCents: 1500 })).toBe(0);
  });
});

describe("paymentShortLabel", () => {
  it("crédito diz as parcelas", () => {
    expect(paymentShortLabel({ paymentMethod: "CREDIT_CARD", installments: 3 })).toBe("Crédito 3x");
    expect(paymentShortLabel({ paymentMethod: "CREDIT_CARD", installments: 1 })).toBe("Crédito à vista");
    expect(paymentShortLabel({ paymentMethod: "CREDIT_CARD", installments: null })).toBe("Crédito");
  });

  it("PIX e débito", () => {
    expect(paymentShortLabel({ paymentMethod: "PIX" })).toBe("PIX");
    expect(paymentShortLabel({ paymentMethod: "DEBIT_CARD" })).toBe("Débito");
  });

  it("sem cobrança usa o texto do back; resposta antiga vira travessão", () => {
    expect(paymentShortLabel({ paymentMethod: null, paymentLabel: "Lets Coins" })).toBe("Lets Coins");
    expect(paymentShortLabel({ paymentMethod: null, paymentLabel: "-" })).toBe("-");
    expect(paymentShortLabel({ paymentMethod: null, paymentLabel: "Sem cobrança (valor zero)" })).toBe("Sem cobrança");
    expect(paymentShortLabel({})).toBe("-");
  });
});
