"use client";

import { useSyncExternalStore } from "react";
import { MAX_QUANTITY } from "@/features/pricing/quote";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { quote, type OrderAddon, type Pricing, type Selection } from "@/features/pricing/quote";
import { cartLineCents, type PricedLine } from "./lineCents";

export { cartLineCents, cartOrderAddonLines } from "./lineCents";
import { cartSummary, snapQuantity } from "@/features/game/configurator";
import type { CartChange } from "./cartPrices";
import { cartLineId } from "./lineId";
import { withoutPaidLines, type PaidLine } from "./openPayments";

/**
 * Carrinho (Figma 2501:3626).
 *
 * ONDE ELE MORA — no navegador, em `localStorage`, e NÃO no backend. Não é
 * atalho: não existe model de carrinho, e o carrinho precisa funcionar para
 * quem ainda não tem conta, que é justamente quem está começando a comprar.
 * Amarrar carrinho a usuário obrigaria a logar antes de escolher.
 *
 * O que se perde, e é consciente: o carrinho não acompanha a pessoa entre
 * navegadores nem dispositivos. Quando existir checkout, ele sobe para o
 * servidor no momento do login/checkout — este store vira a fonte que alimenta
 * essa sincronização, não um concorrente dela.
 *
 * PREÇO EM CENTAVOS, inteiro. Somar `float` de dinheiro erra centavo, e o
 * carrinho é exatamente onde a soma acontece.
 */
export type CartItem = {
  /**
   * Produto + servidor (+ hash da escolha, no serviço) — ver `lineId.ts`.
   */
  id: string;
  productId: string;
  gameSlug: string;
  name: string;
  /** Arte do produto. Vazio = o card mostra o retângulo cinza do design. */
  image?: string;
  /** Logo do jogo, no alto à direita do item. */
  gameLogo?: string;
  /** Servidor/liga escolhido ("Eternal Softcore"). */
  platform: string;
  /**
   * Slug do servidor (2026-11-23): o brinde é POR SERVIDOR, e o rótulo pode
   * repetir em plataformas diferentes. Opcional para o carrinho salvo antes
   * continuar abrindo (aí o brinde casa pelo rótulo — ver `cartGifts`).
   */
  serverSlug?: string;
  unitPriceCents: number;
  quantity: number;
  /** Quando entrou no carrinho — é a data que o card mostra. */
  addedAt: string;
  /**
   * Só SERVIÇO (abas por jogo, 2026-09-28): a escolha do configurador. Vai ao
   * checkout, onde o BACKEND recalcula o preço — `unitPriceCents` aqui é só a
   * prévia. Presente = linha de serviço: a quantidade vem da página do
   * produto (mais de 1 só no preço fixo, 2026-11-11) e só muda no carrinho
   * até `maxUnits`.
   *
   * Opcional para o carrinho salvo por versões anteriores continuar abrindo.
   */
  selection?: Selection;
  /** Resumo da escolha ("Nível 1 → 50 · Prioridade"), para carrinho e checkout. */
  summary?: string;
  /** Horas estimadas do serviço. */
  hours?: number;
  /**
   * Serviço de preço fixo com "Máximo de unidades por compra" (2026-11-11):
   * o contador do carrinho vai de 1 até aqui. Ausente/1 = sem contador. É só
   * conforto de tela — o backend recusa `units` acima do máximo do banco.
   */
  maxUnits?: number;
  /**
   * Catálogo com "Quantidade mínima por compra" (2026-11-17): a linha não
   * desce abaixo disto. Ausente = 1. Conforto de tela — o backend recusa
   * `units` menor que o mínimo do banco.
   */
  minUnits?: number;
  /**
   * Linha cotada por QUANTIDADE (Gold, "Runs" — 2026-11-26, pedido do usuário:
   * aumentar a quantidade no carrinho): a regra e o preço base do produto, para
   * o carrinho mudar a quantidade ESCOLHIDA e refazer a prévia com o mesmo
   * `quote`. São dados públicos da vitrine e só desenham a tela — o checkout
   * manda produto + escolha e o backend recalcula com o produto do banco.
   * Ausente (linha salva antes) = sem contador, como era.
   */
  pricing?: Pricing;
  basePriceCents?: number;
  /**
   * Adicionais escolhidos que valem sobre o PEDIDO TODO (2026-12-07): fora do
   * `unitPriceCents`, somados por `cartLineCents` sobre o carrinho inteiro.
   * Prévia, como o resto — o backend refaz a conta com o produto do banco.
   */
  orderAddons?: OrderAddon[];
};

/**
 * A regra de quantidade da linha (Gold), ou `null` se a linha não muda a
 * quantidade escolhida no carrinho.
 */
export function amountRuleOf(item: Pick<CartItem, "pricing" | "basePriceCents" | "selection">) {
  return item.pricing?.mode === "QUANTITY" && item.basePriceCents !== undefined && item.selection
    ? item.pricing
    : null;
}

/** Linha de serviço: tem escolha (a quantidade só muda se `maxUnits` > 1). */
export function isServiceItem(item: Pick<CartItem, "selection">): boolean {
  return Boolean(item.selection);
}

/** Até quanto a quantidade da linha vai no carrinho. */
export function maxQuantityOf(item: Pick<CartItem, "selection" | "maxUnits">): number {
  return isServiceItem(item) ? Math.max(1, item.maxUnits ?? 1) : MAX_QUANTITY;
}

/** O mínimo da linha (catálogo com quantidade mínima); 1 sem mínimo. */
export function minQuantityOf(item: Pick<CartItem, "selection" | "minUnits">): number {
  return isServiceItem(item) ? 1 : Math.max(1, Math.floor(item.minUnits ?? 1));
}

/**
 * Quantidade por linha SEM teto (2026-10-12: era 99; 2026-10-20: sem o
 * 1.000.000). `MAX_QUANTITY` é só o maior inteiro exato do JS, o mesmo do
 * backend (`common/pricing/quote.ts`). O que limita é o VALOR do carrinho,
 * conferido no backend.
 */
export const MAX_CART_QUANTITY = MAX_QUANTITY;

type CartState = {
  items: CartItem[];
  isOpen: boolean;

  open: () => void;
  close: () => void;

  add: (item: Omit<CartItem, "id" | "addedAt" | "quantity">, quantity?: number) => void;
  setQuantity: (id: string, quantity: number) => void;
  /** Linha de Gold (2026-11-26): troca a quantidade ESCOLHIDA e refaz a prévia. */
  setAmount: (id: string, amount: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** Pagamento confirmado (2026-12-13): tira só as quantidades pagas. */
  removePaid: (lines: PaidLine[]) => void;
  /** O que mudou no catálogo desde que os itens entraram (2026-12-22, `refreshCart.ts`). Não é persistido. */
  changes: CartChange[];
  addChanges: (changes: CartChange[]) => void;
  clearChanges: () => void;
};


export const useCart = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      isOpen: false,
      changes: [],

      open: () => set({ isOpen: true }),
      // Fechou a gaveta = já viu o aviso do que mudou.
      close: () => set({ isOpen: false, changes: [] }),
      addChanges: (changes) =>
        set((state) => {
          const keys = new Set(changes.map((change) => change.key));
          return { changes: [...state.changes.filter((change) => !keys.has(change.key)), ...changes] };
        }),
      clearChanges: () => set({ changes: [] }),

      add: (item, quantity = 1) =>
        set((state) => {
          const id = cartLineId(item.productId, item.platform, item.selection);
          const existing = state.items.find((line) => line.id === id);

          // Serviço: a MESMA escolha de novo substitui a linha (preço de prévia
          // e quantidade da página), sem somar — um boosting 1 → 50 não vira
          // "2x" por clicar duas vezes.
          if (item.selection) {
            const line: CartItem = {
              ...item,
              id,
              quantity: Math.min(Math.max(1, Math.floor(quantity)), maxQuantityOf(item)),
              addedAt: existing?.addedAt ?? new Date().toISOString(),
            };
            return {
              items: existing
                ? state.items.map((current) => (current.id === id ? line : current))
                : [...state.items, line],
              isOpen: true,
            };
          }

          // Adicionar o mesmo produto/servidor SOMA na linha existente em vez de
          // criar outra — duas linhas iguais no carrinho é sempre erro de quem
          // programou, nunca intenção de quem comprou.
          const items = existing
            ? state.items.map((line) =>
                line.id === id
                  ? {
                      ...line,
                      // O mínimo novo vale também para a linha que já estava lá.
                      minUnits: item.minUnits,
                      quantity: Math.min(Math.max(line.quantity + quantity, minQuantityOf(item)), MAX_QUANTITY),
                    }
                  : line,
              )
            : [
                ...state.items,
                {
                  ...item,
                  id,
                  quantity: Math.min(Math.max(quantity, minQuantityOf(item)), MAX_QUANTITY),
                  addedAt: new Date().toISOString(),
                },
              ];

          // Abrir ao adicionar é o retorno de que o clique funcionou: o botão do
          // card não muda de aparência, então sem isto nada acontece na tela.
          return { items, isOpen: true };
        }),

      setQuantity: (id, quantity) =>
        set((state) => ({
          items:
            quantity <= 0
              ? state.items.filter((line) => line.id !== id)
              : state.items.map((line) =>
                  line.id === id
                    ? {
                        ...line,
                        // Serviço: só até o máximo de unidades do produto
                        // (sem máximo, fica a quantidade da página).
                        // Catálogo: nunca abaixo da quantidade mínima.
                        quantity: Math.max(Math.min(quantity, maxQuantityOf(line)), minQuantityOf(line)),
                      }
                    : line,
                ),
        })),

      setAmount: (id, amount) =>
        set((state) => {
          const line = state.items.find((item) => item.id === id);
          const pricing = line ? amountRuleOf(line) : null;
          if (!line || !pricing || line.basePriceCents === undefined) return state;
          const result = quote(line.basePriceCents, pricing, {
            ...line.selection,
            quantity: snapQuantity(pricing, amount),
          });
          if (!result.ok) return state;
          // A escolha faz parte do id (`lineId.ts`): a linha muda de id. Outra
          // linha que já tinha essa escolha sai — a editada a substitui, no
          // lugar dela na lista.
          const nextId = cartLineId(line.productId, line.platform, result.selection);
          const next: CartItem = {
            ...line,
            id: nextId,
            selection: result.selection,
            unitPriceCents: result.totalCents,
            summary: cartSummary(pricing, result),
            hours: result.hours,
            orderAddons: result.orderAddons,
          };
          return {
            items: state.items
              .filter((item) => item.id === id || item.id !== nextId)
              .map((item) => (item.id === id ? next : item)),
          };
        }),

      remove: (id) =>
        set((state) => ({ items: state.items.filter((line) => line.id !== id) })),

      clear: () => set({ items: [] }),

      removePaid: (lines) => set((state) => ({ items: withoutPaidLines(state.items, lines) })),
    }),
    {
      name: "l4t-cart",
      // `isOpen` NÃO é persistido: abrir o site com o carrinho já aberto porque
      // ele ficou aberto ontem é comportamento errado.
      partialize: (state) => ({ items: state.items }),
      version: 1,
    },
  ),
);

/**
 * `true` só depois que o `localStorage` foi lido.
 *
 * O servidor renderiza o carrinho vazio (não tem como saber o que há no
 * navegador). Se o contador do cabeçalho pintasse o valor persistido já na
 * primeira renderização do cliente, o React acusaria divergência de hidratação
 * e descartaria a árvore.
 *
 * `useSyncExternalStore` em vez de `useState` + `useEffect`: o estado de
 * hidratação é do STORE, não do componente. O terceiro argumento é o valor do
 * servidor — sempre `false`, que é o que faz a primeira renderização dos dois
 * lados bater.
 */
export function useCartHydrated() {
  return useSyncExternalStore(
    (onChange) => useCart.persist.onFinishHydration(onChange),
    () => useCart.persist.hasHydrated(),
    () => false,
  );
}

/** Soma das linhas, em centavos. */
export function subtotalCents(items: readonly PricedLine[]) {
  return cartLineCents(items).reduce((total, cents) => total + cents, 0);
}

/** Quantidade total de unidades — o número da bolinha do cabeçalho. */
export function itemCount(items: CartItem[]) {
  return items.reduce((total, line) => total + line.quantity, 0);
}

export function formatCents(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    // Unitário com fração de centavo (2026-11-09); totais são inteiros (2 casas).
    maximumFractionDigits: 4,
  });
}

/** Horas estimadas em pt-BR com duas casas: 19 → "19,00". */
export function formatHours(hours: number) {
  return hours.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Chave da linha NA TELA (2026-11-26). Não é o `id`: na Gold o id muda a cada
 * quantidade digitada (a escolha faz parte dele), e com `key={id}` a linha era
 * remontada a cada tecla — o campo perdia o foco no meio do "10". Produto,
 * servidor e o momento em que entrou não mudam.
 */
export function cartRowKey(item: Pick<CartItem, "productId" | "platform" | "addedAt">): string {
  return `${item.productId}::${item.platform}::${item.addedAt}`;
}
