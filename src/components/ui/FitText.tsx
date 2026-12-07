"use client";

import { useLayoutEffect, useRef, type HTMLAttributes } from "react";

/** Abaixo do layout de computador (`--breakpoint-desk` = 69,875rem). */
export const BELOW_DESK = "(max-width: 69.874rem)";

/**
 * Texto que DIMINUI a fonte até caber (2026-12-07, pedido do usuário: "criar
 * uma regra pra fonte diminuir até caber… isso vai acabar com os textos com
 * '…'"). O CSS do elemento continua dando o tamanho de partida (e o do
 * servidor); aqui só se MEDE no navegador e, se o texto ainda transborda —
 * na largura (`truncate`) ou na altura (`line-clamp`) —, a fonte desce até
 * caber, sem passar de `min`. Os filhos herdam (ex.: as duas linhas do nome).
 *
 * Mede de verdade, em vez de estimar letras × largura média: nomes com muitas
 * letras largas ("Obra-prima de Ramaladni") estouravam a estimativa.
 *
 * `media`: só reduz quando a consulta bate (ex.: só no celular); fora dela o
 * elemento fica com o tamanho do CSS. Refaz ao mudar a largura do elemento e
 * quando as fontes da página terminam de carregar.
 */
export function FitText({
  as: Tag = "span",
  min = 8,
  media,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  as?: "span" | "p" | "h3";
  /** Menor tamanho em px (o "…" do CSS volta a ser a última saída abaixo dele). */
  min?: number;
  media?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    let lastWidth = -1;

    const fit = (force = false) => {
      const width = element.clientWidth;
      if (!force && width === lastWidth) return;
      lastWidth = width;
      element.style.fontSize = "";
      if (media && !window.matchMedia?.(media).matches) return;
      if (!overflows(element)) return;
      const base = parseFloat(getComputedStyle(element).fontSize);
      if (!(base > min)) return;
      // Busca binária no tamanho (meio pixel de precisão basta).
      let low = min;
      let high = base;
      while (high - low > 0.25) {
        const mid = (low + high) / 2;
        element.style.fontSize = `${mid}px`;
        if (overflows(element)) high = mid;
        else low = mid;
      }
      element.style.fontSize = `${low}px`;
    };

    // Sem `ResizeObserver` (testes em jsdom, navegador muito antigo): o texto
    // fica no tamanho do CSS, com o "…" de sempre.
    if (typeof ResizeObserver === "undefined") return;
    fit(true);
    const observer = new ResizeObserver(() => fit());
    observer.observe(element);
    const query = media && window.matchMedia ? window.matchMedia(media) : null;
    const onMedia = () => fit(true);
    query?.addEventListener("change", onMedia);
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) fit(true);
    });
    return () => {
      alive = false;
      observer.disconnect();
      query?.removeEventListener("change", onMedia);
    };
  }, [children, min, media]);

  return (
    <Tag ref={ref as never} {...props}>
      {children}
    </Tag>
  );
}

/** O próprio elemento ou algum filho corta texto (largura ou altura). */
function overflows(element: HTMLElement): boolean {
  if (clips(element)) return true;
  for (const child of element.querySelectorAll<HTMLElement>("*")) {
    if (clips(child)) return true;
  }
  return false;
}

function clips(element: HTMLElement): boolean {
  // Texto só para leitor de tela (`sr-only`, caixa de 1px) não aparece.
  if (element.closest(".sr-only")) return false;
  if (element.scrollHeight > element.clientHeight + 1) return true;
  if (element.scrollWidth > element.clientWidth + 0.5) return true;
  // O texto que invade só o `padding` não aumenta o `scrollWidth`, mas já
  // ganha "…": compara as bordas do PRÓPRIO texto com a área de conteúdo.
  const texts = [...element.childNodes].filter(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
  );
  if (texts.length === 0) return false;
  const style = getComputedStyle(element);
  const box = element.getBoundingClientRect();
  const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
  const right = box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
  const range = document.createRange();
  return texts.some((node) => {
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    return rect.left < left - 0.25 || rect.right > right + 0.25;
  });
}
