import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaymentView } from "./types";

// A tela só precisa do estado inicial aqui: socket, carrinho e rede ficam quietos.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/features/support/socket", () => ({ useSupportSocket: () => ({ socket: null, status: "offline" }) }));
vi.mock("@/features/cart/store", () => ({ useCartHydrated: () => false }));
vi.mock("@/features/cart/settleOpenPayments", () => ({ settleOpenPayment: vi.fn() }));
vi.mock("@/features/consent/gtag", () => ({ trackPurchase: vi.fn() }));
vi.mock("./api", () => ({
  fetchPaymentStatus: vi.fn(() => new Promise(() => {})),
  payPayment: vi.fn(),
  sandboxPayPix: vi.fn(),
}));

import { PaymentStatusClient } from "./PaymentStatusClient";

function pixPayment(expiresInMs: number): PaymentView {
  return {
    id: "p1",
    status: "PENDING",
    method: "PIX",
    amountCents: 4621,
    expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    maxInstallments: 1,
    attemptsLeft: 3,
    pix: { code: "00020126pixcopiaecola", qrBase64: "iVBORw0KGgo=" },
    orders: [],
  };
}

afterEach(() => vi.clearAllMocks());

/**
 * PIX pendente depois do prazo (2026-12-17): o backend ainda espera a
 * confirmação por alguns minutos, mas o QR já venceu na Cielo.
 */
describe("PaymentStatusClient — PIX depois do prazo", () => {
  it("no prazo: mostra o QR e o copia e cola", () => {
    render(<PaymentStatusClient initial={pixPayment(10 * 60_000)} />);
    expect(screen.getByAltText("QR Code do PIX")).toBeInTheDocument();
    expect(screen.getByLabelText("PIX copia e cola")).toHaveValue("00020126pixcopiaecola");
  });

  it("prazo encerrado e ainda pendente: troca o código vencido pelo aviso de confirmação", () => {
    render(<PaymentStatusClient initial={pixPayment(-60_000)} />);
    expect(screen.getByText("Aguardando a confirmação do banco")).toBeInTheDocument();
    expect(screen.getByText(/Não pague este código de novo/)).toBeInTheDocument();
    expect(screen.queryByAltText("QR Code do PIX")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("PIX copia e cola")).not.toBeInTheDocument();
  });
});
