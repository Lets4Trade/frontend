"use client";

import dynamic from "next/dynamic";

/**
 * Os gráficos carregados À PARTE (2026-12-09, "tá meio lagado"): o Chart.js
 * sai do JS inicial da página, que fica interativa antes; os números e a lista
 * não esperam por ele. `ssr: false` porque canvas não tem o que renderizar no
 * servidor. O espaço reservado tem a MESMA altura do gráfico — nada pula
 * quando ele chega.
 */
function placeholder(height: string) {
  function ChartPlaceholder() {
    return <div aria-hidden className={`${height} animate-pulse rounded-[12px] bg-white/[0.03]`} />;
  }
  return ChartPlaceholder;
}

export const SalesOverTimeChart = dynamic(() => import("./Charts").then((m) => m.SalesOverTimeChart), {
  ssr: false,
  loading: placeholder("h-[300px] md:h-[340px]"),
});
export const MethodDoughnut = dynamic(() => import("./Charts").then((m) => m.MethodDoughnut), {
  ssr: false,
  loading: placeholder("mx-auto h-[220px] w-[220px] !rounded-full"),
});
export const HourChart = dynamic(() => import("./Charts").then((m) => m.HourChart), {
  ssr: false,
  loading: placeholder("h-[220px]"),
});
export const WeekdayChart = dynamic(() => import("./Charts").then((m) => m.WeekdayChart), {
  ssr: false,
  loading: placeholder("h-[220px]"),
});
