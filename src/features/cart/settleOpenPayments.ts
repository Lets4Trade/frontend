"use client";

import { useEffect } from "react";
import { fetchPaymentStatus } from "@/features/payment/api";
import { clearPendingPaymentIf } from "@/features/payment/pendingPayment";
import type { PaymentStatus } from "@/features/payment/types";
import { forgetOpenPayment, readOpenPayments } from "./openPayments";
import { useCart } from "./store";

/**
 * Pagamento confirmado → as linhas que ele cobria saem do carrinho
 * (2026-12-13, ver `openPayments.ts`). Expirado ou estornado → esquecido, e o
 * carrinho fica como está. PENDING e FAILED (o pagamento ainda aceita outra
 * tentativa) continuam na lista.
 */
export function settleOpenPayment(payment: { id: string; status: PaymentStatus }) {
  // Pago ou encerrado: o checkout desta aba não pode tentar cobrá-lo de novo.
  if (payment.status === "PAID" || payment.status === "EXPIRED" || payment.status === "REFUNDED") {
    clearPendingPaymentIf(payment.id);
  }
  if (payment.status === "PAID") {
    const record = readOpenPayments().find((item) => item.id === payment.id);
    if (record) useCart.getState().removePaid(record.lines);
    forgetOpenPayment(payment.id);
    return;
  }
  if (payment.status === "EXPIRED" || payment.status === "REFUNDED") forgetOpenPayment(payment.id);
}

let checking = false;

/** Confere os pagamentos em aberto (um de cada vez, sem sobrepor). */
export async function checkOpenPayments() {
  if (checking) return;
  const records = readOpenPayments();
  if (records.length === 0) return;
  checking = true;
  try {
    for (const record of records) {
      const result = await fetchPaymentStatus(record.id);
      if (result.ok) settleOpenPayment(result.payment);
      // Pagamento que não existe mais (ou de outra conta): nada a limpar.
      else if (result.status === 404 || result.status === 403) forgetOpenPayment(record.id);
      // 401 (saiu da conta) e rede: tenta na próxima vez.
    }
  } finally {
    checking = false;
  }
}

/**
 * Montado no botão do carrinho (todas as páginas): confere ao abrir o site e ao
 * voltar para a aba — a pessoa costuma pagar o PIX no app do banco e voltar.
 */
export function useSettleOpenPayments(hydrated: boolean) {
  useEffect(() => {
    // Só com o carrinho já lido do armazenamento: antes disso, tirar linhas
    // mexeria num carrinho vazio e a leitura depois traria tudo de volta.
    if (!hydrated) return;
    void checkOpenPayments();
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkOpenPayments();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [hydrated]);
}
