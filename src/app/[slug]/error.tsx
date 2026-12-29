"use client";

import Link from "next/link";

/**
 * A API não respondeu (nem na segunda tentativa) ao abrir a página de um jogo.
 * Antes isto virava "não encontrado", como se o jogo não existisse (2026-12-29).
 */
export default function GamePageError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="flex min-h-[var(--dvh)] flex-col items-center justify-center gap-[16px] bg-brand-bg px-[24px] text-center font-poppins text-white">
      <h1 className="text-[24px] font-bold">Não conseguimos carregar esta página</h1>
      <p className="max-w-[420px] text-[15px] text-white/70">
        Foi uma falha passageira. Tente de novo em alguns segundos.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="cursor-pointer rounded-[12px] bg-brand-orange px-[24px] py-[12px] text-[15px] font-semibold"
      >
        Tentar de novo
      </button>
      <Link href="/" className="text-[14px] text-white/70 underline">
        Voltar ao início
      </Link>
    </main>
  );
}
