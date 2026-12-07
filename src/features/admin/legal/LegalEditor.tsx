"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toastError, toastOk } from "@/components/ui/Toasts";
import { LegalBody, legalTitle } from "@/features/site/LegalBlocks";
import { parseLegalMarkdown } from "@/features/site/legalMarkdown";
import { cn } from "@/lib/cn";
import { ACTION_FAILED_MESSAGE, runAction } from "@/lib/safeAction";
import { loadLegalVersionAction, saveLegalDocumentAction } from "./actions";
import { MAX_LEGAL_BODY, normalizeLegalBody, type LegalDocKind, type LegalVersionSummary } from "./types";

/**
 * Editor de Termos de Uso / Política de Privacidade (2026-12-07, pedido do
 * usuário: "se eu tiver problema ou precisar mudar algo, ter a opção a
 * alterar").
 *
 * Texto em Markdown simples — o MESMO que a página lê —, com pré-visualização
 * desenhada pelo mesmo componente da página (`LegalBody`). Publicar grava uma
 * versão nova; o histórico ao lado carrega qualquer versão anterior no editor,
 * e publicá-la de novo é como se "volta atrás".
 */
export function LegalEditor({
  kind,
  title,
  href,
  initialBody,
  origin,
  updatedAt,
  updatedBy,
  versions,
  originalBody,
}: {
  kind: LegalDocKind;
  title: string;
  href: string;
  initialBody: string;
  /** "arquivo" = nada salvo ainda; o editor começa do texto atual do site. */
  origin: "painel" | "arquivo" | "vazio";
  updatedAt: string | null;
  updatedBy: string | null;
  versions: LegalVersionSummary[];
  /** O arquivo de `public/docs/` — o texto de antes do painel, sempre recuperável. */
  originalBody: string | null;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialBody);
  const [draft, setDraft] = useState(initialBody);
  const [tab, setTab] = useState<"editar" | "ver">("editar");
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty = normalizeLegalBody(draft) !== normalizeLegalBody(saved);
  const blocks = useMemo(() => parseLegalMarkdown(draft), [draft]);
  const tooLong = draft.length > MAX_LEGAL_BODY;

  // Sair da página com texto não publicado: o navegador pergunta antes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function publish() {
    if (!draft.trim() || tooLong) return;
    startTransition(async () => {
      const result = await runAction(() => saveLegalDocumentAction(kind, draft), {
        ok: false,
        message: ACTION_FAILED_MESSAGE,
      });
      if (!result.ok) {
        toastError(result.message);
        return;
      }
      setSaved(result.data.body);
      setDraft(result.data.body);
      setLoadedFrom(null);
      toastOk(result.data.changed ? `${title} publicado. O site já mostra o texto novo.` : "Nada mudou no texto.");
      router.refresh();
    });
  }

  function loadVersion(version: LegalVersionSummary) {
    startTransition(async () => {
      const result = await runAction(() => loadLegalVersionAction(kind, version.id), {
        ok: false,
        message: ACTION_FAILED_MESSAGE,
      });
      if (!result.ok) {
        toastError(result.message);
        return;
      }
      setDraft(result.data.body);
      setLoadedFrom(`Versão de ${formatWhen(version.createdAt)}`);
      setTab("editar");
    });
  }

  return (
    <div className="mt-[24px] grid gap-[24px] lg:grid-cols-[minmax(0,1fr)_300px]">
      <section className="min-w-0 rounded-[20px] border border-brand-border bg-[image:var(--brand-surface-fill)] p-[18px] sm:p-[24px]">
        <div className="flex flex-wrap items-center justify-between gap-[12px]">
          <div role="tablist" aria-label="Modo" className="flex gap-[6px]">
            {(
              [
                ["editar", "Editar texto"],
                ["ver", "Pré-visualizar"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={cn(
                  "h-[36px] rounded-full border px-[16px] font-poppins text-[13px] font-semibold",
                  tab === value
                    ? "border-brand-orange bg-brand-orange/15 text-white"
                    : "border-white/15 text-brand-fg-muted hover:text-white",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-poppins text-[13px] font-semibold text-brand-orange hover:underline"
          >
            Ver página no site ↗
          </a>
        </div>

        <p className="mt-[12px] font-helvetica text-[13px] leading-[19px] text-brand-fg-subtle">
          {origin === "painel" && updatedAt
            ? `Em vigor desde ${formatWhen(updatedAt)}${updatedBy ? `, publicado por ${updatedBy}` : ""}.`
            : origin === "arquivo"
              ? "Este é o texto que está no site hoje (ainda não foi alterado pelo painel). Ao publicar, ele passa a vir daqui."
              : "Ainda não há texto. Escreva e publique."}
        </p>
        {loadedFrom ? (
          <p
            role="status"
            className="mt-[10px] rounded-[12px] border border-brand-orange/40 bg-brand-orange/10 px-[12px] py-[8px] font-helvetica text-[13px] text-white"
          >
            {loadedFrom} carregada no editor. Publique para voltar a ela, ou descarte.
          </p>
        ) : null}

        {tab === "editar" ? (
          <>
            <label htmlFor={`legal-${kind}`} className="sr-only">
              Texto de {title}
            </label>
            <textarea
              id={`legal-${kind}`}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck
              lang="pt-BR"
              className="mt-[14px] h-[min(62vh,720px)] w-full resize-y rounded-[14px] border border-white/15 bg-black/40 p-[14px] font-mono text-[13px] leading-[20px] text-white outline-none focus:border-brand-orange"
            />
            <p className="mt-[8px] font-helvetica text-[12px] leading-[18px] text-brand-fg-subtle">
              Formatação: <code className="text-white"># Título</code>, <code className="text-white">## Seção</code>,{" "}
              <code className="text-white">### Subseção</code>, <code className="text-white">- item de lista</code>,{" "}
              <code className="text-white">**negrito**</code> e <code className="text-white">---</code> para uma linha. As
              seções numeradas (<code className="text-white">## 1. …</code>) entram no índice. Linha em branco separa
              parágrafos.
            </p>
          </>
        ) : (
          <div className="mt-[14px] max-h-[min(62vh,720px)] overflow-y-auto rounded-[14px] border border-white/10 bg-brand-bg px-[18px] pb-[30px]">
            <h1 className="mt-[24px] font-helvetica text-[26px] leading-[32px] font-bold text-white">
              {legalTitle(blocks) ?? title}
            </h1>
            <LegalBody blocks={blocks} />
          </div>
        )}

        <div className="mt-[16px] flex flex-wrap items-center justify-end gap-[10px]">
          <span
            className={cn(
              "mr-auto font-helvetica text-[12px]",
              tooLong ? "text-red-9" : "text-brand-fg-subtle",
            )}
          >
            {draft.length.toLocaleString("pt-BR")} / {MAX_LEGAL_BODY.toLocaleString("pt-BR")} caracteres
            {dirty ? " · alterações não publicadas" : ""}
          </span>
          <button
            type="button"
            disabled={!dirty || pending}
            onClick={() => {
              setDraft(saved);
              setLoadedFrom(null);
            }}
            className="h-[40px] rounded-full border border-white/15 px-[18px] font-poppins text-[13px] font-semibold text-white disabled:opacity-40"
          >
            DESCARTAR
          </button>
          <button
            type="button"
            disabled={(!dirty && origin === "painel") || pending || !draft.trim() || tooLong}
            onClick={publish}
            className="h-[40px] rounded-full bg-brand-orange px-[20px] font-poppins text-[13px] font-bold text-black disabled:opacity-40"
          >
            {pending ? "PUBLICANDO…" : "PUBLICAR"}
          </button>
        </div>
      </section>

      <aside className="rounded-[20px] border border-brand-border bg-[image:var(--brand-surface-fill)] p-[18px]">
        <h2 className="font-poppins text-[16px] font-semibold text-white">Histórico</h2>
        <p className="mt-[4px] font-helvetica text-[12px] leading-[17px] text-brand-fg-subtle">
          Cada publicação fica guardada. Abra uma versão antiga para conferir ou voltar a ela.
        </p>
        {originalBody && origin === "painel" ? (
          <div className="mt-[12px] flex items-center justify-between gap-[8px] rounded-[12px] border border-dashed border-white/15 px-[12px] py-[8px]">
            <span className="min-w-0">
              <span className="block font-poppins text-[13px] text-white">Texto original</span>
              <span className="block font-helvetica text-[12px] text-brand-fg-subtle">O de antes do painel</span>
            </span>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setDraft(originalBody);
                setLoadedFrom("Texto original");
                setTab("editar");
              }}
              className="shrink-0 font-poppins text-[12px] font-semibold text-brand-orange hover:underline disabled:opacity-40"
            >
              Abrir
            </button>
          </div>
        ) : null}
        {versions.length === 0 ? (
          <p className="mt-[14px] font-helvetica text-[13px] text-brand-fg-muted">Nenhuma versão publicada ainda.</p>
        ) : (
          <ol className="mt-[12px] flex flex-col gap-[8px]">
            {versions.map((version, index) => (
              <li
                key={version.id}
                className="flex items-center justify-between gap-[8px] rounded-[12px] border border-white/10 px-[12px] py-[8px]"
              >
                <span className="min-w-0">
                  <span className="block font-poppins text-[13px] text-white">
                    {formatWhen(version.createdAt)}
                    {index === 0 ? <span className="ml-[6px] text-[11px] text-brand-orange">em vigor</span> : null}
                  </span>
                  <span className="block truncate font-helvetica text-[12px] text-brand-fg-subtle">
                    {version.authorName ?? "—"}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => loadVersion(version)}
                  className="shrink-0 font-poppins text-[12px] font-semibold text-brand-orange hover:underline disabled:opacity-40"
                >
                  Abrir
                </button>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}
