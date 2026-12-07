"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { TextField } from "@/components/ui/TextField";
import { toastOk } from "@/components/ui/Toasts";
import { cn } from "@/lib/cn";
import { ACTION_FAILED_MESSAGE, runAction } from "@/lib/safeAction";
import { MAX_QUICK_REPLY_BODY, normalizeShortcut, type QuickReply } from "./quickReplies";
import {
  createQuickReplyAction,
  deleteQuickReplyAction,
  updateQuickReplyAction,
  type QuickReplyResult,
} from "./quickReplyActions";

type Draft = { id: string | null; shortcut: string; body: string };

/**
 * Mensagens rápidas (2026-12-07, pedido do usuário: "igual no WhatsApp"). O
 * ADMIN ou EDITOR cadastra "/obg" → "Obrigado por contar conosco!"; no chat, o atendente
 * digita "/" e escolhe, e o texto entra no campo de resposta.
 *
 * Atendente abre a mesma janela só para CONSULTAR os atalhos (sem editar).
 */
export function QuickReplyManager({ replies, canEdit }: { replies: QuickReply[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<QuickReplyResult>, success: string, after?: () => void) {
    setError(undefined);
    startTransition(async () => {
      const result = await runAction(action, { ok: false, message: ACTION_FAILED_MESSAGE });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toastOk(success);
      after?.();
      router.refresh();
    });
  }

  function save() {
    if (!draft) return;
    const input = { shortcut: draft.shortcut, body: draft.body };
    const label = `/${normalizeShortcut(draft.shortcut)}`;
    if (draft.id) {
      const id = draft.id;
      run(() => updateQuickReplyAction(id, input), `${label} salva.`, () => setDraft(null));
    } else {
      run(() => createQuickReplyAction(input), `${label} criada.`, () => setDraft(null));
    }
  }

  function remove(reply: QuickReply) {
    if (confirming !== reply.id) {
      setConfirming(reply.id);
      return;
    }
    setConfirming(null);
    run(() => deleteQuickReplyAction(reply.id), `/${reply.shortcut} excluída.`);
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setDraft(null);
          setError(undefined);
          setConfirming(null);
        }
      }}
    >
      <Dialog.Trigger className="h-[50px] rounded-full border border-brand-orange bg-[image:var(--brand-surface-fill)] px-[22px] font-poppins text-[14px] font-bold text-white transition-opacity hover:opacity-90">
        Mensagens rápidas
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
        <Dialog.Content
          className={cn(
            "fixed top-1/2 left-1/2 z-50 w-[680px] max-w-[calc(var(--vw)-32px)]",
            "max-h-[calc(var(--vh)-60px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto",
            "scrollbar-orange rounded-[30px] border border-brand-border bg-brand-surface p-[24px] sm:p-[40px]",
            "shadow-[0_24px_60px_rgba(0,0,0,0.6)]",
          )}
        >
          <Dialog.Title className="font-helvetica text-[25px] leading-[28px] font-bold tracking-[0.25px] text-white">
            Mensagens rápidas
          </Dialog.Title>
          <Dialog.Description className="mt-[10px] font-helvetica text-[15px] leading-[21px] text-brand-placeholder">
            No chat, digite <strong className="text-white">/</strong> e o atalho (ex.:{" "}
            <strong className="text-white">/obg</strong>) e aperte Enter ou Tab: o texto entra no campo de resposta
            para você revisar antes de enviar.
            {canEdit ? "" : " Só admin e editor cadastram e editam as mensagens."}
          </Dialog.Description>

          <ul className="mt-[24px] flex flex-col gap-[8px]">
            {replies.length === 0 ? (
              <li className="rounded-[16px] border border-white/10 px-[16px] py-[14px] font-poppins text-[14px] text-brand-fg-subtle">
                Nenhuma mensagem rápida ainda.
              </li>
            ) : (
              replies.map((reply) => (
                <li
                  key={reply.id}
                  className="flex items-start gap-[12px] rounded-[16px] border border-white/10 bg-black/20 px-[16px] py-[12px]"
                >
                  <span className="shrink-0 rounded-full border border-brand-orange/60 px-[10px] py-[1px] font-poppins text-[13px] font-bold text-brand-orange">
                    /{reply.shortcut}
                  </span>
                  <p className="min-w-0 flex-1 font-poppins text-[13px] leading-[19px] break-words whitespace-pre-wrap text-white/85">
                    {reply.body}
                  </p>
                  {canEdit ? (
                    <span className="flex shrink-0 gap-[12px]">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => {
                          setConfirming(null);
                          setDraft({ id: reply.id, shortcut: reply.shortcut, body: reply.body });
                        }}
                        className="font-poppins text-[13px] font-bold text-white/80 hover:text-white disabled:opacity-50"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => remove(reply)}
                        className={cn(
                          "font-poppins text-[13px] font-bold disabled:opacity-50",
                          confirming === reply.id ? "text-[#ff2828]" : "text-white/50 hover:text-white",
                        )}
                      >
                        {confirming === reply.id ? "Confirmar excluir" : "Excluir"}
                      </button>
                    </span>
                  ) : null}
                </li>
              ))
            )}
          </ul>

          {canEdit ? (
            draft ? (
              <ReplyForm draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSave={save} pending={pending} />
            ) : (
              <button
                type="button"
                onClick={() => setDraft({ id: null, shortcut: "", body: "" })}
                className="mt-[16px] h-[44px] rounded-full border border-white/15 px-[20px] font-poppins text-[14px] font-bold text-white transition-colors hover:border-white/30"
              >
                + Nova mensagem rápida
              </button>
            )
          ) : null}

          {error ? (
            <p role="alert" className="mt-[14px] font-poppins text-[13px] text-brand-orange">
              {error}
            </p>
          ) : null}

          <div className="mt-[28px] flex justify-end">
            <Dialog.Close className="h-[50px] rounded-full border border-brand-border bg-[image:var(--brand-surface-fill)] px-[35px] font-poppins text-[14px] font-bold text-white transition-opacity hover:opacity-90">
              Fechar
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ReplyForm({
  draft,
  onChange,
  onCancel,
  onSave,
  pending,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  onCancel: () => void;
  onSave: () => void;
  pending: boolean;
}) {
  return (
    <form
      className="mt-[20px] flex flex-col gap-[16px] rounded-[20px] border border-white/10 bg-black/20 p-[18px]"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <p className="font-poppins text-[14px] font-bold text-white">
        {draft.id ? "Editar mensagem rápida" : "Nova mensagem rápida"}
      </p>
      <TextField
        label="Atalho (sem acento nem espaço)"
        value={draft.shortcut}
        maxLength={31}
        placeholder="Ex.: obg, pix, prazo"
        autoFocus
        onChange={(event) => onChange({ ...draft, shortcut: event.target.value })}
      />
      <label className="flex flex-col gap-[8px]">
        <span className="font-poppins text-[13px] text-brand-fg-subtle">Texto que entra no chat</span>
        <textarea
          value={draft.body}
          maxLength={MAX_QUICK_REPLY_BODY}
          rows={4}
          placeholder="Ex.: Obrigado por contar conosco! Qualquer coisa é só chamar."
          onChange={(event) => onChange({ ...draft, body: event.target.value })}
          className="scrollbar-orange resize-y rounded-[16px] border border-brand-border bg-[image:var(--brand-surface-fill)] px-[16px] py-[12px] font-poppins text-[14px] text-white outline-none placeholder:text-white/40 focus-visible:border-brand-orange"
        />
      </label>

      <div className="flex justify-end gap-[10px]">
        <button
          type="button"
          onClick={onCancel}
          className="h-[44px] rounded-full border border-white/15 px-[18px] font-poppins text-[14px] text-white/80"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={pending || draft.shortcut.trim() === "" || draft.body.trim() === ""}
          className="h-[44px] rounded-full bg-[image:var(--brand-orange-gradient)] px-[22px] font-poppins text-[14px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </form>
  );
}
