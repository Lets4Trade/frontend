import { cn } from "@/lib/cn";

/**
 * Fogo de "jogo em alta" (2026-12-16, pedido do usuário), ao lado do nome nos
 * menus de jogos. Ligado em Painel → Jogos. Tremula de leve (`.hot-flame` em
 * globals.css); parado para quem pede menos movimento.
 *
 * `off`: só o contorno em cinza, para o botão desligado do painel.
 */
export function HotFlame({ off = false, className }: { off?: boolean; className?: string }) {
  return (
    <span
      role={off ? undefined : "img"}
      aria-hidden={off || undefined}
      aria-label={off ? undefined : "Em alta"}
      title={off ? undefined : "Em alta"}
      className={cn("inline-flex size-[18px] shrink-0", !off && "hot-flame", className)}
    >
      <svg viewBox="0 0 24 24" aria-hidden className="size-full">
        <path
          d="M12.6 1.6c.5 3.2-1 5-2.7 6.9-.5-1-.8-1.8-.8-2.9C5.9 8.2 4 11.2 4 14.5 4 19.1 7.5 22.4 12 22.4s8-3.3 8-7.9c0-5.3-4.2-8.3-7.4-12.9Z"
          fill={off ? "none" : "#ff5a00"}
          stroke={off ? "currentColor" : "none"}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {off ? null : (
          <path
            d="M12.3 10.8c.2 2-1 3-2 4.2-.8 1-1.3 1.9-1.3 3.1 0 2 1.4 3.4 3.2 3.4s3.2-1.4 3.2-3.5c0-2.8-2-4.3-3.1-7.2Z"
            fill="#ffc23d"
          />
        )}
      </svg>
    </span>
  );
}
