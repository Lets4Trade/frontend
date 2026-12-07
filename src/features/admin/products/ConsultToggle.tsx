"use client";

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

/**
 * O logo do WhatsApp em `currentColor` (os traços de `/icons/social/whatsapp.svg`,
 * sem o fundo preto): verde ligado, cinza desligado.
 */
export function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 22.9801 23.1586" fill="currentColor" aria-hidden className={className}>
      <path d="M0.0971052 11.4369C0.0964763 13.4527 0.623566 15.4205 1.62564 17.1551L0.000976562 23.0818L6.07154 21.4915C7.74418 22.4027 9.6274 22.8831 11.5437 22.8838H11.5486C17.8597 22.8838 22.9973 17.7523 23 11.446C23.001 8.38982 21.8108 5.51591 19.6489 3.35399C17.4868 1.19233 14.6119 0.00101253 11.5486 -0.000244141C5.23648 -0.000244141 0.0996207 5.13056 0.0971052 11.4369ZM3.71235 16.8564L3.48568 16.4969C2.53284 14.9831 2.02992 13.2338 2.03064 11.4376C2.03261 6.19594 6.30216 1.93144 11.5522 1.93144C14.0947 1.93251 16.4841 2.92277 18.2812 4.71945C20.0783 6.5163 21.0672 8.90487 21.0665 11.4453C21.0642 16.687 16.7946 20.952 11.5486 20.952H11.5449C9.83673 20.9511 8.16148 20.4928 6.70051 19.6267L6.35283 19.4207L2.75043 20.3644L3.71235 16.8564Z" />
      <path d="M8.68603 6.65548C8.47167 6.17947 8.24608 6.16986 8.04223 6.16151C7.87531 6.15433 7.68449 6.15487 7.49385 6.15487C7.30303 6.15487 6.99299 6.22659 6.73093 6.51248C6.4686 6.79865 5.7294 7.49017 5.7294 8.89665C5.7294 10.3031 6.75474 11.6625 6.89767 11.8534C7.04079 12.044 8.87711 15.0226 11.7854 16.1686C14.2025 17.1208 14.6943 16.9314 15.2189 16.8837C15.7436 16.8361 16.9118 16.1923 17.1502 15.5248C17.3887 14.8573 17.3887 14.2852 17.3172 14.1656C17.2457 14.0465 17.0549 13.9749 16.7687 13.832C16.4826 13.6891 15.0758 12.9974 14.8135 12.902C14.5512 12.8067 14.3605 12.7591 14.1697 13.0454C13.9788 13.3312 13.4309 13.9749 13.2639 14.1656C13.0971 14.3567 12.9301 14.3805 12.644 14.2375C12.3577 14.0941 11.4362 13.7925 10.3429 12.8187C9.49234 12.0609 8.91808 11.1252 8.75116 10.8389C8.58424 10.5531 8.73328 10.3982 8.87676 10.2557C9.00532 10.1277 9.16299 9.92192 9.30619 9.75505C9.44886 9.58809 9.49647 9.46898 9.59188 9.27832C9.68738 9.08749 9.63959 8.92053 9.56816 8.77754C9.49647 8.63455 8.94045 7.22071 8.68603 6.65548Z" />
    </svg>
  );
}
