"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type MouseEvent } from "react";
import { Pagination } from "@/components/ui/Pagination";
import { cn } from "@/lib/cn";
import { loadSalesAction } from "./actions";
import { ExportDialog } from "./ExportDialog";
import {
  CARD_COLOR,
  METHOD_FILTERS,
  PIX_COLOR,
  SITUATION_LABEL,
  STATUS_FILTERS,
  brtDateTime,
  buildHref,
  formatCents,
  formatDay,
  formatInt,
  methodLabel,
  type DashboardQuery,
  type SaleSituation,
  type SalesPage,
} from "./types";

/** Cor de cada situação — a mesma leitura da lista de pedidos do painel. */
const SITUATION_TONE: Record<SaleSituation, string> = {
  PENDENTE: "bg-white/10 text-white/70",
  APROVADO: "bg-[#3b82f6]/15 text-[#93c5fd]",
  EM_ANDAMENTO: "bg-brand-orange/15 text-brand-orange",
  ENTREGUE: "bg-[#22c55e]/15 text-[#86efac]",
  CANCELADO: "bg-[#ef4444]/15 text-[#fca5a5]",
  ESTORNADO: "bg-[#ef4444]/15 text-[#fca5a5]",
  PAGO: "bg-white/10 text-white/70",
};

const CARD = "rounded-[20px] border border-brand-border bg-[image:var(--brand-surface-fill)]";

/**
 * A lista de vendas do dashboard. Client para que trocar de PÁGINA ou de
 * Pix/Cartão busque só a lista (server action) — antes era uma navegação, que
 * refazia o resumo inteiro e redesenhava os gráficos ("tá meio lagado").
 *
 * Os botões continuam LINKS de verdade (abrir em nova aba, copiar endereço
 * funcionam); o clique normal é interceptado e a URL é atualizada com
 * `replaceState`, então recarregar a página mostra o mesmo estado.
 */
export function SalesList({ initialQuery, initial, apiOrigin }: { initialQuery: DashboardQuery; initial: SalesPage | null; apiOrigin: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [sales, setSales] = useState(initial);
  const [pending, startTransition] = useTransition();
  const sectionRef = useRef<HTMLElement>(null);
  // Só a resposta da ÚLTIMA troca vale — cliques rápidos não podem trocar a ordem.
  const lastRequest = useRef(0);

  function go(patch: Partial<DashboardQuery>) {
    const next = { ...query, ...patch };
    if (patch.page === undefined) next.page = 1;
    setQuery(next);
    window.history.replaceState(null, "", buildHref(next, { page: next.page }, "#vendas"));
    const id = ++lastRequest.current;
    startTransition(async () => {
      const page = await loadSalesAction({ from: next.from, to: next.to, method: next.method, status: next.status, page: next.page });
      if (id !== lastRequest.current) return;
      setSales(page);
      if (patch.page !== undefined) sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  /** Clique normal num link da lista vira busca local; Ctrl/⌘/meio continuam abrindo aba. */
  function intercept(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as HTMLElement).closest("a");
    const href = anchor?.getAttribute("href");
    if (!href?.startsWith("/admin/dashboard?")) return;
    event.preventDefault();
    const params = new URLSearchParams(href.split("?")[1].split("#")[0]);
    const page = Number.parseInt(params.get("pagina") ?? "1", 10);
    go({
      method: (params.get("forma") ?? "") as DashboardQuery["method"],
      status: (params.get("situacao") ?? "") as DashboardQuery["status"],
      page: Number.isFinite(page) && page > 0 ? page : 1,
    });
  }

  return (
    <section
      ref={sectionRef}
      id="vendas"
      aria-labelledby="titulo-vendas"
      aria-busy={pending}
      // CAPTURA: roda antes do onClick do <Link> do Next; com o preventDefault
      // aqui o Link não navega (sem isto a página inteira ia ao servidor).
      onClickCapture={intercept}
      className={cn(CARD, "mt-[20px] scroll-mt-[100px] px-[12px] py-[20px] sm:px-[24px] md:px-[32px] md:py-[28px]")}
    >
      <div className="flex flex-wrap items-center justify-between gap-[14px] px-[4px]">
        <h2 id="titulo-vendas" className="font-helvetica text-[20px] leading-none font-bold text-white">
          Vendas {sales ? `(${formatInt(sales.total)})` : ""}
        </h2>
        <div className="flex flex-wrap items-center gap-[8px]">
          <nav aria-label="Forma de pagamento" className="flex gap-[8px]">
            {METHOD_FILTERS.map((filter) => {
              const active = query.method === filter.value;
              return (
                <Link
                  key={filter.value || "todas"}
                  href={buildHref(query, { method: filter.value }, "#vendas")}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "rounded-full px-[16px] py-[7px] font-poppins text-[13px] font-bold transition-colors",
                    active ? "bg-white text-black" : "bg-white/5 text-white/80 hover:bg-white/10",
                  )}
                >
                  {filter.label}
                </Link>
              );
            })}
          </nav>
          <ExportDialog query={query} total={sales ? sales.total : null} apiOrigin={apiOrigin} />
        </div>
      </div>

      {/* Situação do pedido (2026-12-09): "Válidas" deixa os cancelados de fora. */}
      <nav aria-label="Situação do pedido" className="mt-[14px] flex gap-[6px] overflow-x-auto px-[4px] pb-[2px]">
        {STATUS_FILTERS.map((filter) => {
          const active = query.status === filter.value;
          return (
            <Link
              key={filter.value || "validas"}
              href={buildHref(query, { status: filter.value }, "#vendas")}
              scroll={false}
              aria-current={active ? "true" : undefined}
              className={cn(
                "shrink-0 rounded-full border px-[12px] py-[5px] font-poppins text-[12px] font-bold whitespace-nowrap transition-colors",
                active ? "border-brand-orange bg-brand-orange/15 text-brand-orange" : "border-white/10 text-white/60 hover:text-white",
              )}
            >
              {filter.label}
            </Link>
          );
        })}
      </nav>

      <div className={cn("transition-opacity duration-150", pending && "pointer-events-none opacity-50")}>
        {sales === null ? (
          <p className="py-[40px] text-center font-poppins text-[14px] text-white/50">Não conseguimos carregar as vendas agora. Recarregue a página.</p>
        ) : sales.items.length === 0 ? (
          <p className="py-[40px] text-center font-poppins text-[14px] text-white/50">Nenhuma venda neste filtro.</p>
        ) : (
          <>
            <div className="mt-[20px] overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse font-poppins text-[14px]">
                <thead>
                  <tr className="border-b border-brand-hairline text-left text-[12px] text-white/50">
                    <th className="px-[10px] py-[10px] font-normal">#</th>
                    <th className="px-[10px] py-[10px] font-normal">Pedido</th>
                    <th className="px-[10px] py-[10px] font-normal">Data</th>
                    <th className="px-[10px] py-[10px] font-normal">Hora</th>
                    <th className="px-[10px] py-[10px] font-normal">Forma</th>
                    <th className="px-[10px] py-[10px] font-normal">Cliente</th>
                    <th className="px-[10px] py-[10px] font-normal">Situação</th>
                    <th className="px-[10px] py-[10px] text-right font-normal">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.items.map((sale, index) => {
                    const [date, time] = sale.paidAt ? brtDateTime(sale.paidAt) : ["-", "-"];
                    const refunded = sale.status === "REFUNDED";
                    const card = sale.method === "CREDIT_CARD" || sale.method === "DEBIT_CARD";
                    return (
                      <tr key={sale.id} className="border-b border-brand-hairline last:border-0">
                        <td className="px-[10px] py-[12px] text-white/40">{(sales.page - 1) * sales.limit + index + 1}</td>
                        <td className="px-[10px] py-[12px]">
                          {sale.references.length > 0 ? (
                            <span className="flex flex-wrap gap-x-[6px]">
                              {sale.references.map((reference) => (
                                <Link
                                  key={reference}
                                  href={`/admin/pedidos?busca=${encodeURIComponent(reference)}`}
                                  prefetch={false}
                                  className="font-bold text-white underline-offset-2 hover:text-brand-orange hover:underline"
                                >
                                  {reference}
                                </Link>
                              ))}
                            </span>
                          ) : (
                            <span className="text-white/40">-</span>
                          )}
                        </td>
                        <td className="px-[10px] py-[12px] text-white/80">{date}</td>
                        <td className="px-[10px] py-[12px] text-white/80">{time}</td>
                        <td className="px-[10px] py-[12px]">
                          <span className="flex items-center gap-[8px] text-white/80">
                            <span aria-hidden className="size-[8px] shrink-0 rounded-full" style={{ backgroundColor: card ? CARD_COLOR : PIX_COLOR }} />
                            {methodLabel(sale.method)}
                            {card && (sale.brand || sale.installments) ? (
                              <span className="text-[12px] text-white/40">
                                {[sale.brand, sale.installments && sale.installments > 1 ? `${sale.installments}x` : null].filter(Boolean).join(" · ")}
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="max-w-[220px] truncate px-[10px] py-[12px] text-white/80">{sale.customer || "-"}</td>
                        <td className="px-[10px] py-[12px]">
                          <span className={cn("rounded-full px-[10px] py-[3px] text-[11px] font-bold whitespace-nowrap", SITUATION_TONE[sale.situation])}>
                            {SITUATION_LABEL[sale.situation]}
                          </span>
                        </td>
                        <td className="px-[10px] py-[12px] text-right whitespace-nowrap">
                          {refunded ? (
                            <span className="text-white/40 line-through">{formatCents(sale.totalCents)}</span>
                          ) : (
                            <span className="font-bold text-white" title={sale.feeCents > 0 ? `Inclui ${formatCents(sale.feeCents)} de taxa do cartão` : undefined}>
                              {formatCents(sale.totalCents)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* O total é do FILTRO INTEIRO (todas as páginas), não só desta página. */}
            <div className="mt-[16px] flex flex-wrap items-center justify-between gap-[12px] rounded-[14px] bg-brand-orange/10 px-[18px] py-[16px] font-poppins">
              <span className="text-[14px] text-white/80">
                {query.status === "cancelado" ? "Total cancelado" : "Total vendido"} de {formatDay(query.from)} a {formatDay(query.to)}
                {query.method ? ` · ${METHOD_FILTERS.find((m) => m.value === query.method)?.label}` : ""}
                {query.status && query.status !== "cancelado" ? ` · ${STATUS_FILTERS.find((f) => f.value === query.status)?.label}` : ""} ·{" "}
                {formatInt(sales.sum.paid.count)} {sales.sum.paid.count === 1 ? "venda" : "vendas"}
                {sales.sum.refunded.count > 0
                  ? ` (${formatInt(sales.sum.refunded.count)} estornada(s), ${formatCents(sales.sum.refunded.cents)}, fora do total)`
                  : ""}
              </span>
              <span className="font-helvetica text-[24px] leading-none font-bold text-brand-orange">{formatCents(sales.sum.paid.cents)}</span>
            </div>

            <Pagination
              current={sales.page}
              pageCount={sales.pageCount}
              href={(next) => buildHref(query, { page: next }, "#vendas")}
              label="das vendas"
              className="mt-[30px]"
            />
          </>
        )}
      </div>
    </section>
  );
}
