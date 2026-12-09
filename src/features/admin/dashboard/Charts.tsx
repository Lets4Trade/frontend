"use client";

import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
  type ChartOptions,
  type TooltipItem,
} from "chart.js";
import { Bar, Doughnut } from "react-chartjs-2";
import {
  CARD_COLOR,
  PIX_COLOR,
  WEEKDAYS,
  bucketLabel,
  formatCents,
  formatCentsShort,
  formatDay,
  formatInt,
  formatPercent,
  share,
  type DashboardSummary,
} from "./types";

/**
 * Gráficos do dashboard (Chart.js, já dependência do projeto). Client
 * component só com o que desenha — os números chegam prontos do servidor. Só
 * os módulos usados são registrados (tree-shaking), e o pacote só carrega
 * nesta rota do painel.
 */
ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

/**
 * Sem animação (2026-12-09, "tá meio lagado"): a entrada de 1 s do Chart.js,
 * repetida a cada troca de período nos 4 gráficos, era o que dava a sensação
 * de lentidão. O dado aparece pronto.
 */
ChartJS.defaults.animation = false;

const GRID = "rgba(255,255,255,0.08)";
const TICK = "rgba(255,255,255,0.6)";
const FONT = { family: "Poppins, sans-serif", size: 12 };

const TOOLTIP = {
  backgroundColor: "#111",
  borderColor: "rgba(255,255,255,0.15)",
  borderWidth: 1,
  padding: 12,
  titleFont: { ...FONT, weight: "bold" as const },
  bodyFont: FONT,
  footerFont: { ...FONT, weight: "bold" as const },
};

function axes(money: boolean) {
  return {
    x: { stacked: true, grid: { display: false }, ticks: { color: TICK, font: FONT, maxRotation: 0, autoSkipPadding: 12 } },
    y: {
      stacked: true,
      beginAtZero: true,
      grid: { color: GRID },
      border: { display: false },
      ticks: {
        color: TICK,
        font: FONT,
        precision: 0,
        callback: (value: string | number) => (money ? formatCentsShort(Number(value)) : formatInt(Number(value))),
      },
    },
  };
}

/** Vendas por dia (ou mês), Pix e Cartão empilhados. */
export function SalesOverTimeChart({ summary }: { summary: DashboardSummary }) {
  const { series, range } = summary;
  if (series.every((point) => point.pixCount + point.cardCount === 0)) return <EmptyChart tall />;
  const options: ChartOptions<"bar"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    scales: axes(true),
    plugins: {
      legend: { position: "top", align: "end", labels: { color: TICK, font: FONT, usePointStyle: true, boxWidth: 8 } },
      tooltip: {
        ...TOOLTIP,
        callbacks: {
          title: (items) => {
            const key = series[items[0].dataIndex]?.key ?? "";
            return range.bucket === "day" ? formatDay(key) : bucketLabel(key, "month");
          },
          label: (item: TooltipItem<"bar">) => {
            const point = series[item.dataIndex];
            const count = item.datasetIndex === 0 ? point.pixCount : point.cardCount;
            return ` ${item.dataset.label}: ${formatCents(Number(item.raw))} (${formatInt(count)})`;
          },
          footer: (items) => {
            const point = series[items[0].dataIndex];
            return `Total: ${formatCents(point.pixCents + point.cardCents)} · ${formatInt(point.pixCount + point.cardCount)} vendas`;
          },
        },
      },
    },
  };
  return (
    <div className="h-[300px] md:h-[340px]">
      <Bar
        role="img"
        aria-label={`Vendas por ${range.bucket === "day" ? "dia" : "mês"}, Pix e Cartão`}
        options={options}
        data={{
          labels: series.map((point) => bucketLabel(point.key, range.bucket)),
          datasets: [
            { label: "Pix", data: series.map((p) => p.pixCents), backgroundColor: PIX_COLOR, borderRadius: 4, maxBarThickness: 36 },
            { label: "Cartão", data: series.map((p) => p.cardCents), backgroundColor: CARD_COLOR, borderRadius: 4, maxBarThickness: 36 },
          ],
        }}
      />
    </div>
  );
}

/** Pix x Cartão, em valor. */
export function MethodDoughnut({ summary }: { summary: DashboardSummary }) {
  const { pix, card } = summary.methods;
  const total = pix.cents + card.cents;
  if (total === 0) return <EmptyChart />;
  return (
    <div className="relative mx-auto h-[220px] w-[220px]">
      <Doughnut
        role="img"
        aria-label={`Pix ${formatPercent(share(pix.cents, total))}, Cartão ${formatPercent(share(card.cents, total))}`}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          cutout: "70%",
          plugins: {
            legend: { display: false },
            tooltip: {
              ...TOOLTIP,
              callbacks: {
                label: (item) => ` ${item.label}: ${formatCents(Number(item.raw))} (${formatPercent(share(Number(item.raw), total))})`,
              },
            },
          },
        }}
        data={{
          labels: ["Pix", "Cartão"],
          datasets: [{ data: [pix.cents, card.cents], backgroundColor: [PIX_COLOR, CARD_COLOR], borderWidth: 0 }],
        }}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-poppins text-[12px] text-white/60">Pix</span>
        <span className="font-helvetica text-[26px] leading-none font-bold text-white">
          {formatPercent(share(pix.cents, total))}
        </span>
      </div>
    </div>
  );
}

function CountBars({ labels, counts, cents, label }: { labels: string[]; counts: number[]; cents: number[]; label: string }) {
  if (counts.every((count) => count === 0)) return <EmptyChart />;
  const max = Math.max(...counts);
  return (
    <div className="h-[220px]">
      <Bar
        role="img"
        aria-label={label}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: { ...axes(false), x: { ...axes(false).x, stacked: false }, y: { ...axes(false).y, stacked: false } },
          plugins: {
            legend: { display: false },
            tooltip: {
              ...TOOLTIP,
              callbacks: {
                label: (item) => ` ${formatInt(Number(item.raw))} vendas · ${formatCents(cents[item.dataIndex])}`,
              },
            },
          },
        }}
        data={{
          labels,
          datasets: [
            {
              label: "Vendas",
              data: counts,
              // O pico em laranja cheio; o resto mais apagado — o olho acha o horário forte na hora.
              backgroundColor: counts.map((count) => (count === max ? CARD_COLOR : "rgba(255,115,0,0.35)")),
              borderRadius: 4,
              maxBarThickness: 28,
            },
          ],
        }}
      />
    </div>
  );
}

/** Quantidade de vendas por hora do dia (BRT) — ajuda a escalar atendentes. */
export function HourChart({ summary }: { summary: DashboardSummary }) {
  return (
    <CountBars
      label="Vendas por hora do dia"
      labels={summary.hours.map((h) => `${String(h.hour).padStart(2, "0")}h`)}
      counts={summary.hours.map((h) => h.count)}
      cents={summary.hours.map((h) => h.cents)}
    />
  );
}

export function WeekdayChart({ summary }: { summary: DashboardSummary }) {
  return (
    <CountBars
      label="Vendas por dia da semana"
      labels={summary.weekdays.map((w) => WEEKDAYS[w.weekday])}
      counts={summary.weekdays.map((w) => w.count)}
      cents={summary.weekdays.map((w) => w.cents)}
    />
  );
}

function EmptyChart({ tall = false }: { tall?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center font-poppins text-[14px] text-white/40 ${tall ? "h-[300px] md:h-[340px]" : "h-[220px]"}`}
    >
      Sem vendas no período
    </div>
  );
}
