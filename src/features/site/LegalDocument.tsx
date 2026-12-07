import Link from "next/link";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { LegalBody, legalTitle } from "./LegalBlocks";
import { parseLegalMarkdown } from "./legalMarkdown";
import { LEGAL_DOCS, loadLegalSource, type LegalKind } from "./legalSource";

export type { LegalKind } from "./legalSource";
export { LEGAL_DOCS } from "./legalSource";

/**
 * Um documento LEGAL — Termos de Uso ou Política de Privacidade.
 *
 * ── De onde vem o texto ───────────────────────────────────────────────────
 * Desde 2026-12-07, da versão salva no painel (Configurações → Termos e
 * privacidade); sem versão salva, do arquivo de `public/docs/` (Markdown
 * simples, 2026-11-18). Ver `legalSource.ts`.
 *
 * ── Texto puro, nunca HTML ────────────────────────────────────────────────
 * O Markdown vira DADOS (`legalMarkdown.ts`) e os dados viram elementos React
 * (`LegalBlocks.tsx`): todo texto é escapado, sem `dangerouslySetInnerHTML`.
 *
 * ── Sem texto, a página diz isso ─────────────────────────────────────────
 * Não inventamos texto jurídico: faltando tudo, um aviso honesto e o caminho
 * de contato.
 */
export async function LegalDocument({ kind }: { kind: LegalKind }) {
  const source = await loadLegalSource(kind);
  const blocks = source ? parseLegalMarkdown(source.body) : [];
  const hasBody = blocks.some((block) => block.type !== "title");

  return (
    <div className="flex min-h-[var(--dvh)] flex-col bg-brand-bg">
      <SiteHeader />

      <main className="flex-1">
        <article className="mx-auto max-w-[900px] px-4 py-[50px] lg:px-[50px]">
          <h1 className="font-helvetica text-[30px] leading-[36px] font-bold tracking-[0.3px] text-white">
            {legalTitle(blocks) ?? LEGAL_DOCS[kind].title}
          </h1>

          {hasBody ? (
            <LegalBody blocks={blocks} />
          ) : (
            <div className="mt-[35px] rounded-[20px] border border-white/10 bg-brand-surface p-[25px]">
              <p className="font-poppins text-[15px] leading-[26px] text-brand-fg-muted">
                Este documento está sendo preparado e será publicado aqui em breve. Se tiver qualquer dúvida sobre
                como tratamos seus dados ou sobre as regras da loja, fale com a gente pelos canais de{" "}
                <Link href="/venda" className="text-white underline hover:text-brand-orange">
                  atendimento
                </Link>
                .
              </p>
            </div>
          )}
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
