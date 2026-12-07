import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getSessionRole } from "@/features/auth/session";
import { getLegalOverview } from "@/features/admin/legal/data";
import { LegalEditor } from "@/features/admin/legal/LegalEditor";
import { isLegalKind, type LegalDocKind } from "@/features/admin/legal/types";
import { LEGAL_DOCS, readLegalFile } from "@/features/site/legalSource";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Termos e privacidade",
  robots: { index: false, follow: false },
};

/**
 * Configurações → Termos e privacidade (2026-12-07, pedido do usuário). Só
 * ADMIN: é o texto jurídico que o cliente aceita. Um documento por vez
 * (`?doc=termos|privacidade`); a escrita é conferida de novo no backend.
 */
export default async function LegalSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if ((await getSessionRole()) !== "ADMIN") notFound();
  const params = await searchParams;
  const kind: LegalDocKind = isLegalKind(params.doc) ? params.doc : "termos";
  const doc = LEGAL_DOCS[kind];

  const overview = await getLegalOverview(kind);
  // Nada publicado pelo painel ainda: o editor começa do arquivo que o site
  // mostra hoje. Depois, o arquivo continua no histórico como "Texto original".
  const file = await readLegalFile(kind);
  const initialBody = overview?.current?.body ?? file ?? "";
  const origin = overview?.current ? "painel" : file ? "arquivo" : "vazio";


  return (
    <div className="mx-auto w-full max-w-[1400px] px-[16px] pt-[32px] pb-[120px] sm:px-[32px] lg:px-[50px] lg:pt-[50px]">
      <Link href="/admin/configuracoes" className="font-poppins text-[13px] font-semibold text-brand-orange hover:underline">
        ← Configurações da loja
      </Link>
      <h1 className="mt-[10px] font-poppins text-[26px] leading-[32px] font-semibold text-white">Termos e privacidade</h1>
      <p className="mt-[6px] max-w-[760px] font-helvetica text-[15px] text-brand-fg-muted">
        Altere os Termos de Uso e a Política de Privacidade sem precisar de atualização do site. Ao publicar, a página
        muda na hora, e a versão anterior fica guardada no histórico.
      </p>

      <nav aria-label="Documento" className="mt-[20px] flex flex-wrap gap-[8px]">
        {(Object.keys(LEGAL_DOCS) as LegalDocKind[]).map((key) => (
          <Link
            key={key}
            href={`/admin/configuracoes/termos-e-privacidade?doc=${key}`}
            aria-current={key === kind ? "page" : undefined}
            className={cn(
              "flex h-[40px] items-center rounded-full border px-[18px] font-poppins text-[14px] font-semibold",
              key === kind
                ? "border-brand-orange bg-brand-orange/15 text-white"
                : "border-white/15 text-brand-fg-muted hover:text-white",
            )}
          >
            {LEGAL_DOCS[key].title}
          </Link>
        ))}
      </nav>

      {overview ? (
        <LegalEditor
          key={`${kind}:${overview.current?.id ?? "arquivo"}`}
          kind={kind}
          title={doc.title}
          href={doc.href}
          initialBody={initialBody}
          origin={origin}
          updatedAt={overview.current?.createdAt ?? null}
          updatedBy={overview.current?.authorName ?? null}
          versions={overview.versions}
          originalBody={file}
        />
      ) : (
        <p
          role="alert"
          className="mt-[24px] rounded-2xl border border-red-9/50 bg-red-9/10 px-4 py-3 font-helvetica text-[14px] text-white"
        >
          Não conseguimos carregar o documento agora. Recarregue a página em instantes.
        </p>
      )}
    </div>
  );
}
