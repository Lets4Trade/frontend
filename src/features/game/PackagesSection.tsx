import { Pagination } from "@/components/ui/Pagination";
import { FILTER_REL, buildHref, type CatalogQuery } from "./catalog";
import { getCatalog } from "./content";
import { PackageCard } from "./PackageCard";
import { PackageDetail } from "./PackageDetail";
import { ServiceText } from "./ServiceSection";
import { withEffectivePricing } from "./storefrontTabs";
import type { GamePage, GameTab } from "./types";

/**
 * Layout PACOTES de uma aba (Figma 1690:2010): a grade de cards de pacote
 * (1694:2522), seis por linha no desktop, paginada como o catálogo.
 *
 * Servidor e "Selecionar categoria" são os blocos GENÉRICOS da página (os
 * mesmos do catálogo, com as categorias do escopo servidor+aba) — ver
 * `layouts.ts`. Este bloco é só a grade: busca no BANCO já filtrado e
 * paginado (`getCatalog`), nunca a aba inteira na memória.
 */
export async function PackagesSection({
  page,
  query,
  tab,
}: {
  page: GamePage;
  query: CatalogQuery;
  tab: GameTab;
}) {
  // CONTINUAR num card (2026-10-01): a página do pacote SUBSTITUI a grade.
  if (query.pkg) return <PackageDetail page={page} query={query} tab={tab} pkg={query.pkg} />;

  const result = await getCatalog(page, query);
  const products = withEffectivePricing(result.items, tab.layout);

  return (
    <section id="pacotes" aria-label={tab.label} className="scroll-mt-[100px]">
      {products.length === 0 ? (
        <p className="py-[80px] text-center font-helvetica text-[18px] text-brand-fg-muted">
          {query.categories.length > 0
            ? "Nenhum pacote encontrado nesta categoria."
            : "Ainda não há pacotes nesta aba. Fale com o suporte para encomendar."}
        </p>
      ) : (
        <>
          {/* Mesma grade do catálogo (265 de card; ver o comentário do 24 vs
              25 em `ProductGrid`). Abaixo de 1024 a própria `auto-fill`
              reduz as colunas — nada rola na horizontal. */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(265px,100%),265px))] justify-center gap-x-[24px] gap-y-[25px] desk:justify-between">
            {products.map((product) => (
              <PackageCard
                key={product.id}
                product={product}
                fallbackContent={tab.content}
                // A página guarda o número da grade: "Voltar aos pacotes" cai
                // na mesma página da grade de onde a pessoa saiu.
                href={`${buildHref(page.slug, query, { pkg: product.id, page: query.page })}#pacote`}
              />
            ))}
          </div>

          <Pagination
            current={result.page}
            pageCount={result.pageCount}
            href={(next) => buildHref(page.slug, query, { page: next })}
            rel={FILTER_REL}
            label="dos pacotes"
            className="mt-[50px]"
          />
        </>
      )}

      {tab.content ? (
        <div className="mt-[50px]">
          <ServiceText content={tab.content} />
        </div>
      ) : null}
    </section>
  );
}
