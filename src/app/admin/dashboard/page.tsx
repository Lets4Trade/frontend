import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { HourChart, MethodDoughnut, SalesOverTimeChart, WeekdayChart } from "@/features/admin/dashboard/ChartsLazy";
import { PresetLink } from "@/features/admin/dashboard/PresetLink";
import { SalesList } from "@/features/admin/dashboard/SalesList";
import { getDashboardSummary, getSales } from "@/features/admin/dashboard/data";
import {
  CARD_COLOR,
  PIX_COLOR,
  PARAM,
  brtToday,
  buildHref,
  formatCents,
  formatDay,
  formatInt,
  formatPercent,
  parseDashboardQuery,
  percentChange,
  presets,
  previousPeriod,
  share,
  type DashboardQuery,
  type DashboardSummary,
} from "@/features/admin/dashboard/types";
import { requirePanelArea } from "@/features/admin/guard";
import { ADMIN_SHELL } from "@/features/admin/layout";
import { backendOrigin } from "@/features/admin/orders/list";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false },
};

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const CARD = "rounded-[20px] border border-brand-border bg-[image:var(--brand-surface-fill)]";

/**
 * Dashboard de vendas (2026-12-09, pedido do usuário): quanto foi vendido por
 * data, quanto em Pix e em Cartão, e a lista das vendas (id, data, hora, valor)
 * com o total no fim. Mais o que a plataforma já sabe e ajuda a decidir:
 * comparação com o período anterior, ticket médio, horário e dia da semana das
 * vendas, conversão do checkout, jogos/produtos mais vendidos, clientes novos,
 * descontos e a fila de entrega de agora.
 *
 * Venda = pagamento capturado na Cielo (ver `DashboardService` no backend).
 * Server component com o período na URL; gráficos e lista são client.
 */
export default async function AdminDashboardPage({ searchParams }: PageProps) {
  await requirePanelArea("dashboard");
  const today = brtToday();
  const query = parseDashboardQuery(await searchParams, today);
  const previous = previousPeriod(query.from, query.to);
  const period = `${query.from}|${query.to}`;

  // Cabeçalho e filtro saem NA HORA; resumo e lista chegam cada um no seu
  // tempo (Suspense), em paralelo — antes a tela inteira esperava as duas
  // leituras. A `key` com o período faz o esqueleto aparecer assim que se
  // troca de período, em vez de a tela velha ficar parada até a nova chegar.
  return (
    <div className={`${ADMIN_SHELL} pb-[120px]`}>
      <header>
        <h1 className="font-helvetica text-[30px] leading-none font-bold tracking-[0.3px] text-white">Dashboard</h1>
        <p className="mt-[12px] font-poppins text-[15px] text-brand-fg-muted">
          Vendas de {formatDay(query.from)} a {formatDay(query.to)} · comparando com {formatDay(previous.from)} a{" "}
          {formatDay(previous.to)}
        </p>
      </header>

      <PeriodFilter query={query} today={today} />

      <Suspense key={`resumo-${period}`} fallback={<SummarySkeleton />}>
        <SummarySection query={query} />
      </Suspense>

      <Suspense key={`vendas-${period}`} fallback={<ListSkeleton />}>
        <SalesSection query={query} />
      </Suspense>
    </div>
  );
}

async function SummarySection({ query }: { query: DashboardQuery }) {
  const summary = await getDashboardSummary(query);
  if (summary === null) return <Failure />;
  return (
    <>
      <Kpis summary={summary} />
      <Extras summary={summary} />

      <div className="mt-[20px] grid gap-[20px] xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
        <Panel title={summary.range.bucket === "day" ? "Vendido por dia" : "Vendido por mês"}>
          <SalesOverTimeChart summary={summary} />
        </Panel>
        <Panel title="Pix x Cartão">
          <MethodDoughnut summary={summary} />
          <MethodLegend summary={summary} />
        </Panel>
      </div>

      <div className="mt-[20px] grid gap-[20px] lg:grid-cols-2">
        <Panel title="Horário das vendas" hint="Quantidade de vendas por hora (Brasília)">
          <HourChart summary={summary} />
        </Panel>
        <Panel title="Dia da semana" hint="Quantidade de vendas por dia da semana">
          <WeekdayChart summary={summary} />
        </Panel>
      </div>

      <div className="mt-[20px] grid gap-[20px] lg:grid-cols-2">
        <Panel title="Jogos que mais venderam" hint="Valor dos produtos, já com descontos, sem a taxa do cartão">
          <TopList rows={summary.topGames.map((row) => ({ label: row.name, sub: `${formatInt(row.orders)} pedidos`, cents: row.cents }))} />
        </Panel>
        <Panel title="Produtos que mais venderam" hint="Valor dos produtos, já com descontos, sem a taxa do cartão">
          <TopList
            rows={summary.topProducts.map((row) => ({
              label: row.name,
              sub: `${row.game ? `${row.game} · ` : ""}${formatInt(row.orders)} pedidos`,
              cents: row.cents,
            }))}
          />
        </Panel>
      </div>
    </>
  );
}

async function SalesSection({ query }: { query: DashboardQuery }) {
  const sales = await getSales(query);
  return <SalesList key={`${query.method}|${query.status}|${query.page}`} initialQuery={query} initial={sales} apiOrigin={backendOrigin()} />;
}

function SummarySkeleton() {
  const block = cn(CARD, "animate-pulse");
  return (
    <div aria-busy="true" aria-label="Carregando resumo">
      <div className="mt-[20px] grid grid-cols-2 gap-[12px] md:gap-[20px] xl:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={cn(block, "h-[110px] md:h-[122px]")} />
        ))}
      </div>
      <div className="mt-[12px] grid grid-cols-2 gap-[12px] md:mt-[20px] md:gap-[20px] xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cn(block, "h-[112px]")} />
        ))}
      </div>
      <div className="mt-[20px] grid gap-[20px] xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
        <div className={cn(block, "h-[400px]")} />
        <div className={cn(block, "h-[400px]")} />
      </div>
    </div>
  );
}

function ListSkeleton() {
  return <div aria-busy="true" aria-label="Carregando vendas" className={cn(CARD, "mt-[20px] h-[420px] animate-pulse")} />;
}

// ─────────────────────────────── período ───────────────────────────────

function PeriodFilter({ query, today }: { query: DashboardQuery; today: string }) {
  const options = presets(today);
  return (
    <div className={cn(CARD, "mt-[30px] flex flex-wrap items-center gap-[12px] px-[20px] py-[16px]")}>
      <nav aria-label="Período" className="flex flex-wrap gap-[8px]">
        {options.map((option) => {
          const active = option.from === query.from && option.to === query.to;
          return (
            <PresetLink key={option.key} href={buildHref(query, { from: option.from, to: option.to })} active={active}>
              {option.label}
            </PresetLink>
          );
        })}
      </nav>
      {/* Período livre: `next/form` navega sem recarregar a página inteira. A forma de pagamento da lista vai junto. */}
      <Form action="/admin/dashboard" className="ml-auto flex flex-wrap items-center gap-[8px] font-poppins text-[13px] text-white/80">
        <label className="flex items-center gap-[6px]">
          De
          <input type="date" name={PARAM.from} defaultValue={query.from} max={today} required className={DATE_INPUT} />
        </label>
        <label className="flex items-center gap-[6px]">
          até
          <input type="date" name={PARAM.to} defaultValue={query.to} max={today} required className={DATE_INPUT} />
        </label>
        {query.method ? <input type="hidden" name={PARAM.method} value={query.method} /> : null}
        <button type="submit" className="h-[36px] rounded-full bg-white/10 px-[16px] font-bold text-white transition-colors hover:bg-white/20">
          Aplicar
        </button>
      </Form>
    </div>
  );
}

const DATE_INPUT =
  "h-[36px] rounded-[10px] border border-brand-border bg-black/40 px-[10px] text-white [color-scheme:dark] focus:border-brand-orange focus:outline-none";

// ─────────────────────────────── números ───────────────────────────────

function Kpis({ summary }: { summary: DashboardSummary }) {
  const { totals, previousTotals, methods, refunds } = summary;
  // Backend antigo (deploy fora de ordem) ainda não manda `cancelled`.
  const cancelled = summary.cancelled ?? { cents: 0, count: 0 };
  const outside = cancelled.count + refunds.count;
  return (
    <div className="mt-[20px] grid grid-cols-2 gap-[12px] md:gap-[20px] xl:grid-cols-3 2xl:grid-cols-6">
      <Kpi label="Total vendido" value={formatCents(totals.cents)} change={percentChange(totals.cents, previousTotals.cents)} highlight>
        {totals.feeCents > 0 ? `inclui ${formatCents(totals.feeCents)} de taxa do cartão` : "Pix + Cartão"}
      </Kpi>
      <Kpi label="Vendas" value={formatInt(totals.count)} change={percentChange(totals.count, previousTotals.count)}>
        {`${formatInt(previousTotals.count)} no período anterior`}
      </Kpi>
      <Kpi label="Ticket médio" value={formatCents(totals.avgTicketCents)} change={percentChange(totals.avgTicketCents, previousTotals.avgTicketCents)}>
        valor médio por venda
      </Kpi>
      <Kpi label="Pix" value={formatCents(methods.pix.cents)} dot={PIX_COLOR}>
        {`${formatInt(methods.pix.count)} vendas · ${formatPercent(share(methods.pix.cents, totals.cents))} do total`}
      </Kpi>
      <Kpi label="Cartão" value={formatCents(methods.card.cents)} dot={CARD_COLOR}>
        {`${formatInt(methods.card.count)} vendas · ${formatPercent(share(methods.card.cents, totals.cents))} do total`}
      </Kpi>
      {/* Pedido cancelado no painel não é venda (2026-12-09): sai do total e
          aparece aqui, junto dos estornos. A lista filtra cada um. */}
      <Kpi label="Cancelados e estornos" value={formatCents(cancelled.cents + refunds.cents)} tone={outside > 0 ? "warn" : undefined}>
        {outside > 0
          ? `${formatInt(cancelled.count)} cancelado(s) · ${formatInt(refunds.count)} estornado(s), fora do total`
          : "nenhum no período"}
      </Kpi>
    </div>
  );
}

function Kpi({
  label,
  value,
  change,
  dot,
  tone,
  highlight,
  children,
}: {
  label: string;
  value: string;
  change?: number | null;
  dot?: string;
  tone?: "warn";
  highlight?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn(CARD, "min-w-0 px-[14px] py-[16px] md:px-[22px] md:py-[20px]", highlight && "border-brand-orange/60")}>
      <p className="flex items-center gap-[8px] font-poppins text-[13px] text-white/60">
        {dot ? <span aria-hidden className="size-[9px] rounded-full" style={{ backgroundColor: dot }} /> : null}
        {label}
      </p>
      <p className={cn("mt-[10px] font-helvetica text-[20px] leading-none font-bold text-white md:text-[26px]", tone === "warn" && "text-[#fca5a5]")}>
        {value}
      </p>
      <p className="mt-[10px] flex flex-wrap items-center gap-x-[8px] gap-y-[4px] font-poppins text-[12px] text-white/50">
        {change !== undefined ? <Change value={change} /> : null}
        <span>{children}</span>
      </p>
    </div>
  );
}

function Change({ value }: { value: number | null }) {
  if (value === null) return <span className="text-white/40">sem base anterior</span>;
  const up = value > 0.05;
  const down = value < -0.05;
  return (
    <span
      title="Comparado com o período anterior de mesmo tamanho"
      className={cn("rounded-full px-[8px] py-[2px] font-bold", up && "bg-[#22c55e]/15 text-[#4ade80]", down && "bg-[#ef4444]/15 text-[#fca5a5]", !up && !down && "bg-white/10 text-white/60")}
    >
      {up ? "▲" : down ? "▼" : "="} {formatPercent(value, true)}
    </span>
  );
}

/** Segunda linha: checkout, clientes, descontos e a fila de agora. */
function Extras({ summary }: { summary: DashboardSummary }) {
  const { checkout, customers, discounts, awaiting } = summary;
  const decided = checkout.created - checkout.pending;
  return (
    <div className="mt-[12px] grid grid-cols-2 gap-[12px] md:mt-[20px] md:gap-[20px] xl:grid-cols-4">
      <Mini
        title="Conversão do checkout"
        main={decided > 0 ? formatPercent(share(checkout.paid, decided)) : "-"}
        lines={[
          `${formatInt(checkout.created)} cobranças geradas`,
          `${formatInt(checkout.paid)} pagas · ${formatInt(checkout.expired)} expiradas${checkout.failed ? ` · ${formatInt(checkout.failed)} recusadas` : ""}`,
          checkout.pending ? `${formatInt(checkout.pending)} aguardando pagamento agora` : "",
        ]}
      />
      <Mini
        title="Clientes"
        main={`${formatInt(customers.buyers)} compraram`}
        lines={[
          `${formatInt(customers.newBuyers)} primeira compra · ${formatInt(customers.buyers - customers.newBuyers)} voltaram`,
          `${formatInt(customers.signups)} cadastros novos no período`,
        ]}
      />
      <Mini
        title="Descontos dados"
        main={formatCents(discounts.couponCents + discounts.coinsCents)}
        lines={[
          `Cupons: ${formatCents(discounts.couponCents)} em ${formatInt(discounts.couponOrders)} pedidos`,
          `Lets Coins: ${formatCents(discounts.coinsCents)}`,
        ]}
      />
      <Mini
        title="Fila de entrega agora"
        main={`${formatInt(awaiting.approved + awaiting.inProgress)} pedidos`}
        lines={[`${formatInt(awaiting.approved)} aprovados · ${formatInt(awaiting.inProgress)} em andamento`]}
        href="/admin/pedidos?situacao=APROVADO"
      />
    </div>
  );
}

function Mini({ title, main, lines, href }: { title: string; main: string; lines: string[]; href?: string }) {
  const body = (
    <>
      <p className="font-poppins text-[13px] text-white/60">{title}</p>
      <p className="mt-[8px] font-helvetica text-[18px] leading-none font-bold text-white md:text-[22px]">{main}</p>
      <ul className="mt-[10px] space-y-[3px] font-poppins text-[12px] text-white/50">
        {lines.filter(Boolean).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  );
  return href ? (
    <Link href={href} className={cn(CARD, "block min-w-0 px-[14px] py-[16px] transition-colors hover:border-brand-orange/50 md:px-[22px] md:py-[18px]")}>
      {body}
    </Link>
  ) : (
    <div className={cn(CARD, "min-w-0 px-[14px] py-[16px] md:px-[22px] md:py-[18px]")}>{body}</div>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={cn(CARD, "min-w-0 px-[20px] py-[20px] md:px-[28px] md:py-[24px]")}>
      <h2 className="font-helvetica text-[18px] leading-none font-bold text-white">{title}</h2>
      {hint ? <p className="mt-[6px] font-poppins text-[12px] text-white/50">{hint}</p> : null}
      <div className="mt-[18px]">{children}</div>
    </section>
  );
}

function MethodLegend({ summary }: { summary: DashboardSummary }) {
  const { pix, card } = summary.methods;
  const total = pix.cents + card.cents;
  const rows = [
    { label: "Pix", color: PIX_COLOR, data: pix },
    { label: "Cartão", color: CARD_COLOR, data: card },
  ];
  return (
    <ul className="mt-[18px] space-y-[10px] font-poppins text-[13px]">
      {rows.map((row) => (
        <li key={row.label} className="flex items-center justify-between gap-[12px]">
          <span className="flex items-center gap-[8px] text-white/80">
            <span aria-hidden className="size-[10px] rounded-full" style={{ backgroundColor: row.color }} />
            {row.label} · {formatInt(row.data.count)} vendas
          </span>
          <span className="font-bold text-white">
            {formatCents(row.data.cents)} <span className="font-normal text-white/50">({formatPercent(share(row.data.cents, total))})</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function TopList({ rows }: { rows: { label: string; sub: string; cents: number }[] }) {
  if (rows.length === 0) return <p className="py-[30px] text-center font-poppins text-[14px] text-white/40">Sem vendas no período</p>;
  const max = Math.max(...rows.map((row) => row.cents), 1);
  return (
    <ol className="space-y-[14px]">
      {rows.map((row, index) => (
        <li key={`${row.label}-${row.sub}`}>
          <div className="flex items-baseline justify-between gap-[12px] font-poppins text-[13px]">
            <span className="min-w-0 truncate text-white">
              <span className="mr-[8px] text-white/40">{index + 1}.</span>
              {row.label}
              <span className="ml-[8px] text-[11px] text-white/40">{row.sub}</span>
            </span>
            <span className="shrink-0 font-bold text-white">{formatCents(row.cents)}</span>
          </div>
          <div className="mt-[6px] h-[6px] overflow-hidden rounded-full bg-white/5">
            <div className="h-full rounded-full bg-brand-orange" style={{ width: `${Math.max(2, (row.cents / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function Failure() {
  return (
    <div className={cn(CARD, "mt-[20px] px-[24px] py-[40px] text-center font-poppins text-[14px] text-white/60")}>
      Não conseguimos carregar o resumo agora. Recarregue a página em instantes.
    </div>
  );
}
