"use client";

import { WhatsAppGlyph } from "@/components/ui/WhatsAppGlyph";
import { cn } from "@/lib/cn";

/**
 * Botão do "Consulte aqui" nas listas do painel (2026-12-07, pedido do
 * usuário): o ícone do WhatsApp liga e desliga o produto SEM PREÇO, com o
 * botão de consultar no lugar do COMPRE AQUI. Colorido = ligado; cinza = o
 * produto vende normalmente. Só existe em aba de CATÁLOGO (quem chama decide).
 */
export function ConsultToggle({
  on,
  changed = false,
  disabled = false,
  busy = false,
  name,
  onClick,
  className,
}: {
  on: boolean;
  /** Rascunho ainda não salvo (Editar preços): borda laranja, como o olho. */
  changed?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** Nome do produto, para o leitor de tela. */
  name: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={onClick}
      aria-pressed={on}
      aria-label={on ? `Voltar ${name} a ter preço na loja` : `Trocar o preço de ${name} por "Consulte aqui"`}
      title={
        on
          ? "Consulte aqui: sem preço, botão do WhatsApp na loja (clique para voltar o preço)"
          : "Com preço na loja (clique para virar \"Consulte aqui\" pelo WhatsApp)"
      }
      className={cn(
        "inline-flex size-[32px] items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-30",
        changed ? "border-brand-orange/70" : "border-transparent",
        "hover:bg-white/10",
        busy && "animate-pulse",
        className,
      )}
    >
      <WhatsAppGlyph className={cn("size-[18px] transition-colors", on ? "text-[#25d366]" : "text-white/35")} />
    </button>
  );
}
