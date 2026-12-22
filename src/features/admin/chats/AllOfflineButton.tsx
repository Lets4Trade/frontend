"use client";

import { useState, useTransition } from "react";
import { toastError, toastOk } from "@/components/ui/Toasts";
import { ConfirmDeleteDialog } from "@/features/admin/ConfirmDeleteDialog";
import { setAllOfflineAction } from "./presenceActions";
import { PRESENCE_CHANGED_EVENT } from "./presenceEvent";

/** Chats → "DEIXAR TODOS OFFLINE" (2026-12-22, pedido do usuário). Só ADMIN. */
export function AllOfflineButton() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await setAllOfflineAction();
      setOpen(false);
      if (!result.ok) {
        toastError(result.message);
        return;
      }
      // O meu próprio botão, no topo do painel, também mudou.
      window.dispatchEvent(new Event(PRESENCE_CHANGED_EVENT));
      toastOk(
        result.count === 0
          ? "Ninguém estava online."
          : result.count === 1
            ? "1 atendente ficou offline."
            : `${result.count} atendentes ficaram offline.`,
      );
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-[40px] items-center gap-[8px] rounded-full border border-white/15 px-[16px] font-poppins text-[13px] font-bold text-white transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
      >
        <span aria-hidden className="size-[9px] rounded-full bg-[#ef4444]" />
        DEIXAR TODOS OFFLINE
      </button>
      <ConfirmDeleteDialog
        open={open}
        title="Deixar todos os atendentes offline?"
        description="Todos somem do chat da loja agora, inclusive você. Cada um só volta quando clicar em Online de novo."
        confirmLabel="DEIXAR OFFLINE"
        pendingLabel="DESLIGANDO..."
        pending={pending}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
