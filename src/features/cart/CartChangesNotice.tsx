"use client";

import type { CartChange } from "./cartPrices";
import { formatCents, useCart } from "./store";

/** O que mudou no carrinho desde que o item entrou (2026-12-22). Gaveta e checkout. */
export function CartChangesNotice({ className = "" }: { className?: string }) {
  const changes = useCart((state) => state.changes);
  const clearChanges = useCart((state) => state.clearChanges);
  if (changes.length === 0) return null;

  return (
    <div
      role="status"
      className={`rounded-[14px] border border-brand-orange/40 bg-brand-orange/10 px-[14px] py-[11px] font-helvetica text-[13px] leading-[19px] text-white ${className}`}
    >
      <div className="flex items-start justify-between gap-[10px]">
        <strong className="font-bold">Seu carrinho foi atualizado</strong>
        <button
          type="button"
          onClick={clearChanges}
          className="shrink-0 rounded-full px-[6px] font-poppins text-[12px] font-semibold text-white/70 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
        >
          Entendi
        </button>
      </div>
      <ul className="mt-[4px] flex flex-col gap-[3px]">
        {changes.map((change) => (
          <li key={change.key} className="break-words [overflow-wrap:anywhere] text-white/85">
            {changeText(change)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function changeText(change: CartChange): string {
  switch (change.kind) {
    case "price":
      return `${change.name}: o preço mudou de ${formatCents(change.from)} para ${formatCents(change.to)}.`;
    case "addons":
      return `${change.name}: o valor dos adicionais mudou.`;
    case "quantity":
      return `${change.name}: a quantidade permitida mudou e foi ajustada.`;
    case "unavailable":
      return `${change.name}: não está mais à venda e saiu do carrinho.`;
    case "options":
      return `${change.name}: as opções mudaram e ele saiu do carrinho. Escolha de novo na página do produto.`;
  }
}
