"use client";

import { applyCurrentPrices, readCurrentProducts, type CartChange } from "./cartPrices";
import { useCart } from "./store";

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";
/** Quem está pagando espera no máximo isto; passou, segue como antes. */
const TIMEOUT_MS = 5000;
/** O mesmo teto do backend. */
const MAX_IDS = 100;

let running: Promise<CartChange[]> | null = null;

/**
 * Relê os preços e atualiza o carrinho (2026-12-22). Chamado ao abrir a gaveta,
 * ao abrir o checkout e antes de criar o pedido. Devolve o que mudou, já
 * guardado em `useCart().changes` para a tela avisar.
 *
 * Falha (rede, backend anterior a esta rota) = nada muda: quem decide o valor
 * continua sendo o backend, no fechamento.
 */
export function refreshCart(): Promise<CartChange[]> {
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}

async function run(): Promise<CartChange[]> {
  const ids = [...new Set(useCart.getState().items.map((item) => item.productId))].slice(0, MAX_IDS);
  if (API_URL === "" || ids.length === 0) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // Público e igual para todos: sem cookie de sessão.
    const response = await fetch(`${API_URL}/cart/prices`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "x-pt-surface": "client" },
      credentials: "omit",
      cache: "no-store",
      body: JSON.stringify({ productIds: ids }),
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const products = readCurrentProducts(((await response.json()) as { data?: { products?: unknown } }).data?.products);
    if (!products) return [];

    // O carrinho de AGORA, não o de antes da consulta.
    const current = useCart.getState().items;
    const { items, changes } = applyCurrentPrices(current, products, new Set(ids));
    if (items !== current) useCart.setState({ items });
    if (changes.length > 0) useCart.getState().addChanges(changes);
    return changes;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
