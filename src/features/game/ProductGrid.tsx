import { Pagination } from "@/components/ui/Pagination";
import { FILTER_REL, buildHref, type CatalogQuery } from "./catalog";
import { getContacts } from "@/features/site/contacts";
import { getCatalog } from "./content";
import { ProductCard } from "./ProductCard";
import type { GamePage } from "./types";

/**
 * Grade de produtos (Figma 1374:1859 e irmãos): seis colunas de 265px a cada
 * 290, quatro linhas a cada 442.
 *
 * `auto-fill` em vez de seis colunas fixas porque o número de produtos por
 * página é editável — com `grid-cols-6` uma página de 4 itens deixaria dois
 * buracos e uma de 30 estouraria a faixa.
 *
 * É `async` desde 2026-09-10: os produtos vêm do BANCO, já filtrados e
 * paginados, em vez de serem recortados em memória de um catálogo semente. O
 * componente é server component, então a espera acontece na renderização e o
 * navegador recebe a página pronta — sem estado de carregamento e sem o
 * catálogo inteiro viajando pela rede.
 */
export async function ProductGrid({
  page,
  query,
}: {
  page: GamePage;
  query: CatalogQuery;
}) {
  // Em paralelo: o contato é a mesma leitura cacheada do cabeçalho/rodapé.
  const [result, contacts] = await Promise.all([getCatalog(page, query), getContacts()]);

  // O carrinho mostra o NOME do servidor e o logo do jogo. O produto já traz o
  // rótulo do seu próprio servidor; o do filtro entra como reserva para o
  // produto que não tem servidor cadastrado.
  const server = page.servers.items.find((item) => item.slug === query.server);
  const context = {
    gameSlug: page.slug,
    platform: server?.label ?? page.name,
    serverSlug: server?.slug,
    gameLogo: page.identity.logo?.src,
    // "Consulte aqui" (2026-11-17): a mensagem do WhatsApp e o link da loja.
    gameName: page.name,
    serverLabel: server?.label,
    whatsappHref: contacts.whatsapp?.href,
  };

  if (result.items.length === 0) {
    // Vazio por FILTRO e vazio por CATÁLOGO dizem coisas diferentes (mesma regra
    // da listagem do painel): "com esses filtros" numa aba que ainda não tem
    // produto nenhum faz a pessoa procurar um filtro que não aplicou.
    const filtering = query.search !== "" || query.categories.length > 0;
    return (
      <p className="py-[80px] text-center font-helvetica text-[18px] text-brand-fg-muted">
        {filtering
          ? "Nenhum item encontrado com esses filtros."
          : server && page.servers.items.length > 1
            ? `Ainda não há produtos em ${server.label}. Veja outro servidor ou fale com o suporte.`
            : "Ainda não há produtos nesta aba. Fale com o suporte para encomendar."}
      </p>
    );
  }

  return (
    <>
      {/*
        `gap-x` de 24 e não 25: seis cards de 265 com 25 de vão dão 1715px, um
        pixel a mais que a faixa de 1714 — o arquivo arredonda a margem direita
        para 102 em vez de 103. Com 25 o `auto-fill` cabe só CINCO colunas e a
        grade do arquivo (6×4) vira 5×5. O `justify-between` devolve o pixel.
      */}
      {/* Celular (2026-10-09): duas colunas fluidas (o card é fluido abaixo de `lg`). */}
      <div className="grid grid-cols-2 gap-[10px] md:grid-cols-3 md:gap-[16px] lg:grid-cols-4 desk:grid-cols-[repeat(auto-fill,265px)] desk:justify-between desk:gap-x-[24px] desk:gap-y-[25px]">
        {result.items.map((product) => (
          <ProductCard key={product.id} product={product} context={context} />
        ))}
      </div>

      <Pagination
        current={result.page}
        pageCount={result.pageCount}
        href={(next) => buildHref(page.slug, query, { page: next })}
        rel={FILTER_REL}
        label="do catálogo"
        className="mt-[50px]"
      />
    </>
  );
}
