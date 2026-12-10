/**
 * Dashboard de vendas (2026-12-09) — tipos e regras PURAS (servidor e cliente
 * importam daqui; a leitura do backend fica em `data.ts`).
 *
 * Datas são DIAS CIVIS de Brasília (`YYYY-MM-DD`). BRT é UTC-3 fixo desde
 * 2019 — o backend usa a mesma conta (`brt-date.util`).
 */

export type SalesMethodKind = "PIX" | "CREDIT_CARD" | "DEBIT_CARD";

export type SeriesPoint = { key: string; pixCents: number; pixCount: number; cardCents: number; cardCount: number };

export type DashboardSummary = {
  range: { from: string; to: string; days: number; bucket: "day" | "month" };
  previous: { from: string; to: string };
  totals: { cents: number; count: number; feeCents: number; avgTicketCents: number };
  previousTotals: { cents: number; count: number; avgTicketCents: number };
  methods: {
    pix: { cents: number; count: number; feeCents: number };
    card: { cents: number; count: number; feeCents: number };
  };
  refunds: { cents: number; count: number };
  /** Pagos cujo pedido foi CANCELADO no painel: fora do total (2026-12-09). */
  cancelled: { cents: number; count: number };
  series: SeriesPoint[];
  hours: { hour: number; count: number; cents: number }[];
  weekdays: { weekday: number; count: number; cents: number }[];
  checkout: { created: number; paid: number; pending: number; failed: number; expired: number };
  topGames: { name: string; orders: number; cents: number }[];
  topProducts: { name: string; game: string | null; orders: number; cents: number }[];
  customers: { buyers: number; newBuyers: number; signups: number };
  discounts: { couponCents: number; coinsCents: number; couponOrders: number };
  awaiting: { approved: number; inProgress: number };
};

export type Sale = {
  id: string;
  references: string[];
  paidAt: string | null;
  method: SalesMethodKind | null;
  status: "PAID" | "REFUNDED";
  /** Situação: estorno, pedido(s) cancelado(s) ou o status do pedido. */
  situation: SaleSituation;
  customer: string;
  amountCents: number;
  feeCents: number;
  totalCents: number;
  brand: string | null;
  installments: number | null;
};

export type SaleSituation = "PENDENTE" | "APROVADO" | "EM_ANDAMENTO" | "ENTREGUE" | "CANCELADO" | "ESTORNADO" | "PAGO";

export const SITUATION_LABEL: Record<SaleSituation, string> = {
  PENDENTE: "Pendente",
  APROVADO: "Aprovado",
  EM_ANDAMENTO: "Em andamento",
  ENTREGUE: "Entregue",
  CANCELADO: "Cancelado",
  ESTORNADO: "Estornado",
  PAGO: "Pago",
};

type SumBlock = { count: number; cents: number; feeCents: number };

export type SalesPage = {
  items: Sale[];
  total: number;
  page: number;
  limit: number;
  pageCount: number;
  sum: { paid: SumBlock; refunded: SumBlock };
};

// ─────────────────────────────── URL ───────────────────────────────

export const PARAM = { from: "de", to: "ate", method: "forma", status: "situacao", page: "pagina" } as const;

export const METHOD_FILTERS = [
  { value: "", label: "Todas" },
  { value: "pix", label: "Pix" },
  { value: "cartao", label: "Cartão" },
] as const;
export type MethodFilter = (typeof METHOD_FILTERS)[number]["value"];

/**
 * Situação do pedido (2026-12-09). "" = vendas válidas: pedidos cancelados
 * no painel ficam fora (aparecem só em "Cancelados").
 */
export const STATUS_FILTERS = [
  { value: "", label: "Válidas" },
  { value: "aprovado", label: "Aprovados" },
  { value: "andamento", label: "Em andamento" },
  { value: "entregue", label: "Entregues" },
  { value: "pendente", label: "Pendentes" },
  { value: "cancelado", label: "Cancelados" },
  { value: "estornado", label: "Estornados" },
] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

export type DashboardQuery = { from: string; to: string; method: MethodFilter; status: StatusFilter; page: number };

/** Mesmo teto do backend. */
export const MAX_RANGE_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;
const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Hoje em Brasília, `YYYY-MM-DD`. */
export function brtToday(now: Date = new Date()): string {
  return new Date(now.getTime() - BRT_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, delta: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + delta * DAY_MS).toISOString().slice(0, 10);
}

function isDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS) + 1;
}

/** Atalhos de período. Calculados a partir de "hoje" em BRT. */
export function presets(today: string): { key: string; label: string; from: string; to: string }[] {
  const [year, month] = today.split("-");
  const monthStart = `${year}-${month}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  return [
    { key: "hoje", label: "Hoje", from: today, to: today },
    { key: "ontem", label: "Ontem", from: addDays(today, -1), to: addDays(today, -1) },
    { key: "7d", label: "7 dias", from: addDays(today, -6), to: today },
    { key: "30d", label: "30 dias", from: addDays(today, -29), to: today },
    { key: "mes", label: "Este mês", from: monthStart, to: today },
    { key: "mes-passado", label: "Mês passado", from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { key: "ano", label: "Este ano", from: `${year}-01-01`, to: today },
  ];
}

type RawParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * Lê e VALIDA a URL. Data inválida, invertida, no futuro ou período acima de um
 * ano cai no padrão (últimos 30 dias) em vez de mostrar erro — o backend
 * recusaria com 400 e a tela ficaria vazia.
 */
export function parseDashboardQuery(params: RawParams, today: string): DashboardQuery {
  let from = first(params[PARAM.from]);
  let to = first(params[PARAM.to]);
  if (!isDay(to) || to > today) to = today;
  if (!isDay(from)) from = addDays(to, -29);
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  const rawMethod = first(params[PARAM.method]);
  const method = (METHOD_FILTERS.some((m) => m.value === rawMethod) ? rawMethod : "") as MethodFilter;
  const rawStatus = first(params[PARAM.status]);
  const status = (STATUS_FILTERS.some((s) => s.value === rawStatus) ? rawStatus : "") as StatusFilter;
  const page = Number.parseInt(first(params[PARAM.page]), 10);
  return { from, to, method, status, page: Number.isFinite(page) && page > 0 ? page : 1 };
}

/** O período anterior de mesmo tamanho (a mesma conta do backend), sem esperar a API. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, -(daysBetween(from, to) - 1)), to: prevTo };
}

/** Endereço do dashboard com parte da query trocada. Mudar filtro volta à página 1. */
export function buildHref(query: DashboardQuery, patch: Partial<DashboardQuery>, hash = ""): string {
  const next = { ...query, ...patch };
  if (patch.page === undefined) next.page = 1;
  const search = new URLSearchParams();
  search.set(PARAM.from, next.from);
  search.set(PARAM.to, next.to);
  if (next.method) search.set(PARAM.method, next.method);
  if (next.status) search.set(PARAM.status, next.status);
  if (next.page > 1) search.set(PARAM.page, String(next.page));
  return `/admin/dashboard?${search.toString()}${hash}`;
}

/** Query string da API (nomes em inglês do backend). */
export function apiQuery(query: DashboardQuery, withList = false): string {
  const search = new URLSearchParams({ from: query.from, to: query.to });
  if (withList && query.method) search.set("method", query.method);
  if (withList && query.status) search.set("status", query.status);
  if (withList && query.page > 1) search.set("page", String(query.page));
  return search.toString();
}

export type ExportFormat = "xlsx" | "csv" | "txt";

/** Link do arquivo exportado: MESMO período, forma e situação da lista (sem a página). */
export function exportHref(apiOrigin: string, query: DashboardQuery, format: ExportFormat): string {
  return `${apiOrigin}/api/v1/admin/dashboard/sales/export?${apiQuery({ ...query, page: 1 }, true)}&format=${format}`;
}

// ─────────────────────────────── formatação ───────────────────────────────

/**
 * Cor do Pix (a da marca Pix) e do cartão (laranja da loja). Aqui e não no
 * `Charts.tsx`: constante exportada de módulo "use client" chega ao server
 * component como referência, não como o texto.
 */
export const PIX_COLOR = "#32bcad";
export const CARD_COLOR = "#ff7300";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const BRL_SHORT = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const INT = new Intl.NumberFormat("pt-BR");

export const formatCents = (cents: number) => BRL.format(cents / 100);
/** Eixo do gráfico: "R$ 1,2 mil". */
export const formatCentsShort = (cents: number) => BRL_SHORT.format(cents / 100);
export const formatInt = (value: number) => INT.format(value);

/** `2026-12-09` → `09/12/2026` (ou `09/12` curto). */
export function formatDay(day: string, short = false): string {
  const [year, month, date] = day.split("-");
  return short ? `${date}/${month}` : `${date}/${month}/${year}`;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Rótulo do eixo X: dia `09/12` ou mês `dez/26`. */
export function bucketLabel(key: string, bucket: "day" | "month"): string {
  if (bucket === "day") return formatDay(key, true);
  const [year, month] = key.split("-");
  return `${MONTHS[Number(month) - 1]}/${year.slice(2)}`;
}

export const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Data e hora de um instante em Brasília: `['09/12/2026', '14:05']`. */
export function brtDateTime(iso: string): [string, string] {
  const shifted = new Date(Date.parse(iso) - BRT_OFFSET_MS).toISOString();
  return [`${shifted.slice(8, 10)}/${shifted.slice(5, 7)}/${shifted.slice(0, 4)}`, shifted.slice(11, 16)];
}

/**
 * Variação contra o período anterior. `null` quando não dá para comparar
 * (anterior zerado) — "+∞%" não informa nada.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

/** Fatia de um total em %, sem dividir por zero. */
export function share(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}

export function formatPercent(value: number, signed = false): string {
  const text = `${Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  if (!signed) return text;
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text;
}

export function methodLabel(method: SalesMethodKind | null): string {
  if (method === "PIX") return "Pix";
  if (method === "CREDIT_CARD") return "Crédito";
  if (method === "DEBIT_CARD") return "Débito";
  return "-";
}
