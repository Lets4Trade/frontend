import { useCallback, useEffect, type MouseEvent as ReactMouseEvent, type RefObject } from "react";

/**
 * O cursor fica na caixa de mensagem (2026-12-15, pedido do usuário: "pra ficar
 * igual o zap"). Usado pelo popup, pelo chat do pedido e pelo painel da equipe.
 *
 * O cursor volta para a caixa ao abrir a conversa, ao voltar para a aba, ao
 * clicar numa área vazia e ao começar a digitar (ou dar Ctrl+V) fora dela.
 * Nunca é TIRADO de outro campo, de uma janela aberta ou de um texto
 * selecionado para copiar.
 *
 * Só com mouse: no celular, focar abre o teclado por cima da conversa. Lá o
 * teclado continua aberto ao enviar porque a caixa não é mais desativada
 * durante o envio (`disabled` tira o foco, e era essa a causa do problema) e
 * porque o botão usa `keepComposerFocus`.
 */

const EDITABLE = 'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"], [role="menu"]';
const INTERACTIVE = `${EDITABLE}, a, button, summary, label, [role="button"], [role="option"], [role="menuitem"]`;

type Composer = HTMLInputElement | HTMLTextAreaElement;

const hasMouse = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;

const hasSelection = () => {
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed;
};

/** O elemento está na "área" desta caixa: no popup, só o popup; com outra janela aberta, nada. */
function canTakeFrom(composer: Composer, from: Element | null): boolean {
  const panel = composer.closest('[role="dialog"]');
  if (panel) return from === null || from === document.body || panel.contains(from);
  return document.querySelector('[role="dialog"], [role="alertdialog"]') === null;
}

export function useComposerFocus(
  ref: RefObject<Composer | null>,
  /** Mudou (imagem anexada, botão que terminou a ação): o cursor volta, se estiver solto. */
  trigger?: unknown,
) {
  const focusComposer = useCallback(() => {
    // `preventScroll`: na tela do pedido a página não pode pular até o chat.
    ref.current?.focus({ preventScroll: true });
  }, [ref]);

  useEffect(() => {
    const composer = ref.current;
    if (!composer || !hasMouse() || hasSelection()) return;
    const active = document.activeElement;
    if (active?.closest(EDITABLE) || !canTakeFrom(composer, active)) return;
    focusComposer();
  }, [ref, trigger, focusComposer]);

  useEffect(() => {
    if (!hasMouse()) return;

    const onClick = (event: MouseEvent) => {
      const composer = ref.current;
      const target = event.target instanceof Element ? event.target : null;
      if (!composer || !target || target.closest(INTERACTIVE) || hasSelection()) return;
      const panel = composer.closest('[role="dialog"]');
      if (panel ? panel.contains(target) : canTakeFrom(composer, target)) focusComposer();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const composer = ref.current;
      if (!composer || event.defaultPrevented || event.altKey) return;
      const paste = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v";
      // "Dead" = acento (´ ~ ^). Espaço fica de fora: rola a página e aciona botões.
      const typing =
        !event.ctrlKey && !event.metaKey && event.key !== " " && (event.key.length === 1 || event.key === "Dead");
      if (!paste && !typing) return;
      const active = document.activeElement;
      if (active?.closest(EDITABLE) || !canTakeFrom(composer, active)) return;
      // Focar no `keydown` basta: o navegador entrega a letra (ou a colagem) à caixa.
      focusComposer();
    };

    const onWindowFocus = () => {
      const composer = ref.current;
      const active = document.activeElement;
      if (!composer || (active && active !== document.body) || hasSelection()) return;
      if (canTakeFrom(composer, active)) focusComposer();
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("focus", onWindowFocus);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onWindowFocus);
    };
  }, [ref, focusComposer]);

  return focusComposer;
}

/** `onMouseDown` do botão de enviar: o toque não tira o cursor da caixa (no celular, o teclado não fecha). */
export function keepComposerFocus(event: ReactMouseEvent) {
  event.preventDefault();
}

/** Envio falhou: o texto volta à caixa, antes do que já tenha sido digitado depois dele. */
export function restoreDraft(failed: string, current: string): string {
  return current.trim() ? `${failed} ${current}` : failed;
}
