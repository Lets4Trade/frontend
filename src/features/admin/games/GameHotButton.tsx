"use client";

import { useTransition } from "react";
import { HotFlame } from "@/components/ui/HotFlame";
import { toastError, toastOk } from "@/components/ui/Toasts";
import { ACTION_FAILED_MESSAGE, runAction } from "@/lib/safeAction";
import { setGameHotAction } from "./actions";

/**
 * Painel → Jogos (2026-12-16): liga/desliga o fogo de "em alta" ao lado do nome
 * nos menus de jogos. Grava na hora, como o olho: o mesmo clique desfaz.
 */
export function GameHotButton({ id, name, hot }: { id: string; name: string; hot: boolean }) {
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const result = await runAction(() => setGameHotAction(id, !hot), {
        ok: false,
        message: ACTION_FAILED_MESSAGE,
      });
      if (!result.ok) {
        toastError(result.message);
        return;
      }
      toastOk(hot ? `${name} saiu de "em alta".` : `${name} está em alta no menu de jogos.`);
    });
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={hot}
      aria-label={`${name} em alta no menu de jogos`}
      title={hot ? "Em alta no menu (clique para tirar o fogo)" : "Marcar como em alta (fogo no menu de jogos)"}
      className={
        "flex size-[36px] items-center justify-center rounded-[10px] border transition-colors disabled:opacity-40 " +
        (hot
          ? "border-brand-orange/60 bg-brand-orange/10"
          : "border-white/10 text-white/50 hover:bg-white/5 hover:text-white")
      }
    >
      <HotFlame off={!hot} />
    </button>
  );
}
