"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { METHOD_FILTERS, STATUS_FILTERS, exportHref, formatDay, formatInt, type DashboardQuery, type ExportFormat } from "./types";

const FORMATS: { value: ExportFormat; label: string; ext: string; hint: string }[] = [
  { value: "xlsx", label: "Planilha Excel", ext: ".xlsx", hint: "Valores como número (dá para somar), data e hora separadas, filtro nas colunas." },
  { value: "csv", label: "CSV", ext: ".csv", hint: "Para importar em outro sistema ou no Google Planilhas." },
  { value: "txt", label: "Texto", ext: ".txt", hint: "Relatório simples, para ler no Bloco de Notas ou mandar numa conversa." },
];

/**
 * "Exportar" (2026-12-09, pedido do usuário): escolhe Excel, CSV ou TXT e
 * baixa as vendas do FILTRO ATUAL da lista — mesmo período e mesma forma de
 * pagamento. O arquivo sai direto do backend (cookie de sessão, `@Roles('ADMIN')`).
 */
export function ExportDialog({ query, total, apiOrigin }: { query: DashboardQuery; total: number | null; apiOrigin: string }) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const methodLabel = METHOD_FILTERS.find((m) => m.value === query.method)?.label ?? "Todas";
  const statusLabel = STATUS_FILTERS.find((f) => f.value === query.status)?.label ?? "Válidas";

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="rounded-full border border-brand-border px-[16px] py-[6px] font-poppins text-[13px] font-bold text-white transition-colors hover:border-brand-orange hover:text-brand-orange">
        Exportar
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[91] w-[calc(var(--vw)-32px)] max-w-[480px] -translate-x-1/2 -translate-y-1/2 rounded-[20px] border border-brand-border bg-brand-surface p-[24px] shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
          <Dialog.Title className="font-poppins text-[18px] font-bold text-white">Exportar vendas</Dialog.Title>
          <Dialog.Description className="mt-[8px] font-poppins text-[13px] leading-[20px] text-white/60">
            {formatDay(query.from)} a {formatDay(query.to)} · {methodLabel} · {statusLabel}
            {total !== null ? ` · ${formatInt(total)} ${total === 1 ? "venda" : "vendas"}` : ""}
            <br />O arquivo segue o filtro da lista.
          </Dialog.Description>

          <fieldset className="mt-[18px] space-y-[10px]">
            <legend className="sr-only">Formato do arquivo</legend>
            {FORMATS.map((option) => (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer items-start gap-[12px] rounded-[14px] border px-[16px] py-[12px] transition-colors",
                  format === option.value ? "border-brand-orange bg-brand-orange/10" : "border-brand-border hover:border-white/30",
                )}
              >
                <input
                  type="radio"
                  name="formato"
                  value={option.value}
                  checked={format === option.value}
                  onChange={() => setFormat(option.value)}
                  className="mt-[4px] accent-[#ff7300]"
                />
                <span>
                  <span className="block font-poppins text-[14px] font-bold text-white">
                    {option.label} <span className="font-normal text-white/50">{option.ext}</span>
                  </span>
                  <span className="mt-[2px] block font-poppins text-[12px] leading-[18px] text-white/60">{option.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="mt-[22px] flex flex-wrap justify-end gap-[10px]">
            <Dialog.Close className="h-[42px] rounded-full border border-white/15 px-[20px] font-poppins text-[13px] font-bold text-white/85 transition-colors hover:bg-white/5">
              Cancelar
            </Dialog.Close>
            <a
              href={exportHref(apiOrigin, query, format)}
              onClick={() => setOpen(false)}
              className={cn(
                "flex h-[42px] items-center rounded-full bg-brand-orange px-[22px] font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90",
                total === 0 && "pointer-events-none opacity-40",
              )}
              aria-disabled={total === 0}
            >
              Baixar
            </a>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
