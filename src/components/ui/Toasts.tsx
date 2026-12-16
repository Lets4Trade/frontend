"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { ToastBar, Toaster, toast, useToasterStore } from "react-hot-toast";

/**
 * Os avisos efêmeros do painel.
 *
 * ── Por que toast e não um bloco na página ─────────────────────────────────
 * As telas do painel vinham mostrando "Página publicada", "Sessão salva" e os
 * erros de salvamento como um parágrafo empurrando o conteúdo para baixo. Isso
 * custa espaço permanente por uma informação que dura três segundos — e, pior,
 * MOVE o que a pessoa estava olhando no instante em que ela terminou uma ação.
 *
 * `react-hot-toast` já era dependência do projeto e ninguém a usava (o
 * `ToasterWrapper` saiu no enxugamento). Não é dependência nova.
 *
 * ── O que continua sendo bloco na página ───────────────────────────────────
 * CONDIÇÃO não é EVENTO. "A lista de produtos está escondida" e "escolha ao
 * menos uma categoria" descrevem o estado atual do formulário e precisam ficar
 * visíveis enquanto durarem — um toast que some deixaria a pessoa sem saber por
 * que o botão não salva. Toast é para o que aconteceu, não para o que é.
 */

/**
 * Monta a área de toasts. Vai no layout do painel, uma vez só.
 *
 * `aria-live` é responsabilidade da biblioteca: ela já renderiza a região com
 * `role="status"`, então um leitor de tela anuncia o aviso sem que ele roube o
 * foco de quem está no meio de um formulário.
 */
export function AdminToaster() {
  return (
    <Toaster
      position="bottom-right"
      // Ficam até a pessoa FECHAR (2026-12-01, pedido do usuário: "duram muito
      // pouco, têm que ficar até clicar para fechar"). Antes: 3 s / 4 s.
      toastOptions={{
        duration: Infinity,
        // A moldura é a MESMA das superfícies flutuantes do site (menu da conta,
        // select): raio 20, `brand-surface`, borda e sombra. Duas aparências
        // diferentes para a mesma ideia é o começo de um tema inconsistente.
        style: {
          borderRadius: "20px",
          background: "var(--brand-surface)",
          border: "1px solid var(--brand-border)",
          boxShadow: "0 16px 40px rgba(0,0,0,.5)",
          color: "var(--brand-fg)",
          fontFamily: "var(--font-poppins), system-ui, sans-serif",
          fontSize: "14px",
          maxWidth: "420px",
          padding: "14px 18px",
        },
        success: { iconTheme: { primary: "var(--brand-rating)", secondary: "#000" } },
      }}
    >
      {(item) => (
        <ToastBar toast={item}>
          {({ icon, message }) => (
            <>
              {icon}
              {message}
              <button
                type="button"
                onClick={() => toast.dismiss(item.id)}
                aria-label="Fechar aviso"
                className="ml-[4px] flex size-[26px] shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X aria-hidden className="size-[15px]" />
              </button>
            </>
          )}
        </ToastBar>
      )}
    </Toaster>
  );
}

/**
 * Um aviso por vez (2026-12-16, pedido do usuário: "no lugar de empilhar, só
 * sobrepor"). Como eles ficam até fechar, três salvamentos viravam três caixas.
 * `remove` (e não `dismiss`) tira o anterior na hora, sem animação de saída, e o
 * novo entra no lugar — dá para perceber que mudou mesmo com o texto igual.
 */
function only(show: () => void) {
  toast.remove();
  show();
}

/** Confirmação de algo que acabou de dar certo. */
export function toastOk(message: string) {
  only(() => toast.success(message));
}

/**
 * O canto dos avisos, para quem divide o lugar com eles (card de mensagem do
 * chat). `busy`: há aviso na tela, espere a vez em vez de ficar por baixo.
 * `clearOk`: tira a confirmação porque chegou algo mais importante — ERRO fica,
 * a pessoa precisa ler.
 */
export function useToastSlot() {
  const { toasts } = useToasterStore();
  const latest = useRef(toasts);
  useEffect(() => {
    latest.current = toasts;
  }, [toasts]);
  const clearOk = useCallback(() => {
    for (const item of latest.current) if (item.type === "success") toast.remove(item.id);
  }, []);
  return { busy: toasts.some((item) => item.visible), clearOk };
}

/**
 * Falha de uma ação.
 *
 * A mensagem do backend chega aqui como TEXTO — nunca como HTML. É a mesma
 * regra do resto do painel: o corpo de erro vem de outro serviço e pode ecoar
 * algo que um cliente digitou.
 */
export function toastError(message: string) {
  only(() => toast.error(message));
}
