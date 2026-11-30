import type { ServiceSection } from "./sectionContent";
import type { BlogCardTexts } from "@/features/home/blogCard";
import type { SectionView } from "@/features/site/content";
import type { ComponentProps } from "react";
import type { ReviewsSection } from "@/features/home/ReviewsSection";
import type { VideoSection } from "@/features/home/VideoSection";
/**
 * Schema de conteúdo da página de jogo (Figma 1116:314).
 *
 * A REGRA desta tela é que ela seja 100% editável pelo admin. Então nada aqui é
 * texto ou imagem escrita no componente: TUDO que aparece na página — rótulo de
 * aba, nome de servidor, pergunta de FAQ, ordem das seções — é um campo deste
 * schema. Os componentes só sabem desenhar; quem decide o que aparece é o dado.
 *
 * Consequência prática, e é o motivo de a tela NÃO ser posicionada em absoluto
 * como a home: o admin vai escrever textos de tamanhos que o arquivo do Figma
 * não previu. Um título de duas linhas, uma resposta de FAQ com o dobro do
 * comprimento. Coordenada fixa quebraria na primeira edição, então esta página
 * é montada em FLUXO, com os espaçamentos do arquivo.
 *
 * ── O que já vem do BANCO e o que ainda não ────────────────────────────────
 * Desde 2026-09-10 a identidade (nome, arte), as abas e os servidores são LIDOS
 * do backend, e o catálogo vem de uma chamada própria e paginada. O que
 * continua vindo do conteúdo semente é o material editorial — banners,
 * referências, notícias e FAQ —, porque não existe model nem tela de edição
 * para ele. Ver `content.ts`, que é a única fronteira de dados desta página.
 */

import type { Pricing } from "@/features/pricing/quote";
import type { GameSectionKey } from "./sections";
import type { GameDescriptionGroup } from "./description";
import type { ServerPlatform } from "./serverPlatform";

/** Imagem editável. `width`/`height` são as do arquivo original, para o `next/image`. */
export type ImageRef = {
  src: string;
  alt?: string;
  width: number;
  height: number;
};

/**
 * Arte do banner no CELULAR (2026-10-16): 2:1, a proporção da caixa do slider
 * abaixo de 640px. Medida recomendada no painel = o dobro da exibida (~390px).
 */
export const MOBILE_BANNER = { width: 800, height: 400 } as const;

/** Slide do banner do topo (1715×490 no arquivo). */
export type GameBanner = {
  id: string;
  image: ImageRef;
  /** Arte do celular (2:1, abaixo de 640px). Ausente = recorta a `image`. */
  mobileImage?: ImageRef;
  /** Para onde o slide leva. Vazio = arte sem ação. */
  href?: string;
};

/**
 * Como a aba desenha a página (contratos `.claude/context/game-tabs.md` e
 * `game-tabs-v2.md`):
 *   CATALOG   servidores → categorias → grade (o layout de sempre);
 *   SERVICE   textos à esquerda + card configurador à direita (Figma 1708:3266);
 *   QUANTITY  gold: quantidades prontas + quantidade livre + card "Preço" (1629:631);
 *   PACKAGES  categorias + grade de pacotes; CONTINUAR abre o configurador (1690:2010);
 *   SELL      "Venda pra nós" DENTRO da página do jogo (1798:772) — sem produto;
 *   LINK      não filtra nada: leva para `href` ("/fidelidade").
 * SERVICE, QUANTITY e PACKAGES são COTADOS (`QUOTED_LAYOUTS` em `quote.ts`).
 */
export type GameTabLayout = "CATALOG" | "SERVICE" | "QUANTITY" | "PACKAGES" | "SELL" | "LINK";

/**
 * Os textos da aba (SERVICE/QUANTITY/PACKAGES) e da página do pacote. Markdown
 * RESTRITO + imagem do painel, nunca HTML — formato em `sectionContent.ts`.
 */
export type ServiceContent = { sections: ServiceSection[] };

/** Aba do jogo: MOEDAS, ITENS, GOLD, BOOSTING… */
export type GameTab = {
  /** O slug da aba — é o que vai em `?aba=`. */
  id: string;
  label: string;
  icon: ImageRef;
  href: string;
  layout: GameTabLayout;
  /** SERVICE, QUANTITY e PACKAGES. */
  content?: ServiceContent;
  /**
   * Servidores (slugs) onde a aba aparece (2026-11-17). Ausente/vazio = em
   * todos. Ver `tabShowsOnServer`.
   */
  serverSlugs?: string[];
  /**
   * Título e descrição no Google escritos no painel (2026-11-27). Ausentes =
   * automáticos (`features/game/seo.ts`).
   */
  seoTitle?: string;
  seoDescription?: string;
};

/**
 * Servidor / liga do jogo.
 *
 * A identidade é o SLUG, e não o id do banco: o servidor escolhido viaja na URL
 * pública (`?servidor=fate-of-the-vaal-sc`), que é compartilhada, entra no
 * histórico do navegador e é indexada. Um cuid ali não serviria a ninguém.
 */
export type GameServer = {
  slug: string;
  label: string;
  /** PC / PlayStation / Xbox (2026-11-22): ícone monocromático ao lado do nome. */
  platform?: ServerPlatform;
  /**
   * Aba para onde o clique NESTE servidor leva (2026-11-30): preenchida por
   * `scopePageToQuery` só quando a aba aberta não aparece nele — aí vai para
   * a primeira aba que aparece. Ausente = continua na aba aberta.
   */
  switchTab?: string;
};

/**
 * Categoria de produto, marcável no painel "Selecionar categoria".
 *
 * `id` é o SLUG (é o que vai na URL, `?categoria=<slug>`). Dois níveis no
 * máximo (contrato C da FASE 4): marcar o pai filtra também os produtos das
 * filhas — quem inclui é o backend.
 */
export type GameCategory = {
  id: string;
  label: string;
  /** Slug do pai; `null`/ausente na categoria de primeiro nível. */
  parentId?: string | null;
  /** Subcategorias. Sempre vazio numa subcategoria. */
  children: GameCategory[];
  /** Escopo (abas por jogo): ausente/`null` = vale para todos os servidores. */
  serverSlug?: string | null;
  /** Escopo: ausente/`null` = vale para todas as abas. */
  tabSlug?: string | null;
};

export type GameProduct = {
  id: string;
  name: string;
  /** Nome em inglês (2026-10-08): segunda linha do card. Ausente = só o `name`. */
  nameEn?: string;
  /** Onde o título do card quebra em duas linhas (2026-11-17). Ausente = uma linha. */
  nameBreak?: number;
  /** Em centavos: dinheiro não passa por `float`. Já COM o desconto do pacote. */
  priceCents: number;
  /**
   * Desconto do pacote (2026-10-27, aba de catálogo): o percentual e o preço
   * cheio. Ausentes = sem desconto. Quem calcula é o backend.
   */
  discountPercent?: number;
  listPriceCents?: number;
  /** Selo do card no canto superior ESQUERDO ("Novo", "Em alta"…), 2026-11-04. */
  badgeText?: string;
  /** "Consulte aqui" (2026-11-17): sem preço; o card leva ao WhatsApp. */
  consultOnly?: boolean;
  /** Quantidade mínima por compra (2026-11-17). Ausente = 1. */
  minUnits?: number;
  image?: ImageRef;
  /** Ausente quando o produto não tem servidor cadastrado. */
  serverSlug?: string;
  serverLabel?: string;
  /** Ausente enquanto o produto não foi classificado numa categoria. */
  categorySlug?: string;
  categoryLabel?: string;
  /** A aba em que o produto aparece — o `tabSlug` da API. */
  tabId: string;
  /**
   * Regra de preço de SERVIÇO, já validada por `pricingSchema`. Ausente = FIXED
   * (produto de catálogo, ou serviço sem regra).
   */
  pricing?: Pricing;
  /** A regra veio e NÃO passou na validação: o serviço fica indisponível. */
  pricingInvalid?: boolean;
  /**
   * Tópicos do card de PACOTE ("Manual Boosting Guarantee"). Texto puro, já
   * saneado (≤ 12 × 200). Vazio quando a API não manda — inclusive o backend
   * anterior a 2026-09-30, que nem conhece o campo.
   */
  highlights: string[];
  /**
   * Textos da página do PACOTE (à esquerda, "What you will get"...) — POR
   * produto desde 2026-10-01. Ausente = a página usa os textos da aba.
   */
  content?: ServiceContent;
  /**
   * Banner da TELA DO SERVIÇO (página do pacote, topo do configurador),
   * separado da arte do card (2026-10-06). Ausente = usa `image`.
   */
  banner?: ImageRef;
};

export type GameReference = {
  id: string;
  author: string;
  avatar?: ImageRef;
  /** 0 a 5. O arquivo desenha cinco caixinhas; as vazias ficam sem estrela. */
  rating: number;
  body: string;
};

export type GameNewsItem = {
  id: string;
  title: string;
  excerpt: string;
  image?: ImageRef;
  avatar?: ImageRef;
  /** Logo do jogo, no canto da capa (2026-11-09, como no blog). */
  logo?: string;
  tag: string;
  date: string;
  href?: string;
};

export type FaqGroup = {
  id: string;
  title: string;
  items: { id: string; question: string; answer: string }[];
};

/** O grupo "Dúvidas frequentes", onde a descrição do jogo é desenhada. */
export const FAQ_DESCRIPTION_GROUP = "duvidas";

/**
 * As seções da página. TODAS reordenam e todas podem ser escondidas — ver
 * `sections.ts`, que é onde elas ganham rótulo, ordem padrão e espaçamento.
 *
 * Até 2026-09-10 só quatro entravam aqui, com a justificativa de que "sem a
 * identidade e o catálogo não existe página de jogo". Isso confundia "não pode
 * SUMIR" com "não pode MUDAR DE LUGAR": quem monta a página pode querer a grade
 * de produtos acima do banner, e nada nisso ameaça a página.
 */
export type { GameSectionKey };

export type GamePage = {
  /** Id do jogo no banco (2026-11-22): a página publicada é `jogo-<id>`. */
  id?: string;
  slug: string;
  /** Nome do jogo, usado em `<title>` e nos textos que o admin não escreveu. */
  name: string;
  seo: { title: string; description: string };

  banners: GameBanner[];

  identity: {
    /**
     * Arte do jogo. Opcional: o cadastro do painel permite criar o jogo antes
     * de ter a arte pronta, e a página não pode depender dela para existir.
     *
     * Sem `width`/`height` de propósito — a arte é subida pelo admin e não tem
     * proporção conhecida. A caixa é fixa (199,435 × 163,82 no arquivo) e a
     * imagem entra dentro dela por `object-contain`, que é o que impede um logo
     * largo de sair esticado.
     */
    logo?: { src: string; alt?: string };
    /** "Compre Moedas De Path Of Exile 2" — já resolvido, custom ou derivado. */
    heading: string;
    /**
     * O que o ADMIN escreveu no builder, quando escreveu algo.
     *
     * Existe separado do `heading` porque os dois se comportam diferente ao
     * trocar de aba: o derivado acompanha a aba ("Compre Gold De…" vira "Compre
     * Itens De…"), e o escrito à mão NÃO — ele é o título da página, não o da
     * aba. Sem esta distinção, `withActiveTab` apagava o título personalizado no
     * primeiro clique numa aba.
     */
    customHeading?: string;
    /** A moeda "4" à direita das abas. Opcional: nem todo jogo precisa dela. */
    coin?: ImageRef & { href?: string };
  };

  /**
   * Abas do BANCO (ativas, por posição). Pode ser VAZIA: jogo sem aba ativa
   * desenha a página sem catálogo (ver `GamePageSections`).
   */
  tabs: GameTab[];
  /**
   * Endereços antigos de abas renomeadas (2026-11-27): `?aba=velho` → slug da
   * aba de hoje. A página responde com redirect permanente.
   */
  tabAliases?: Record<string, string>;
  /** Qual aba está ativa nesta página. */
  activeTabId: string;

  servers: { label: string; items: GameServer[] };
  categories: { label: string; items: GameCategory[] };

  /**
   * Quantos cards por página. O arquivo desenha 6×4.
   *
   * Os PRODUTOS não moram mais aqui: eles vêm de `getCatalog()`, numa chamada
   * própria que já chega filtrada, ordenada e paginada pelo banco. Carregá-los
   * junto da página obrigaria a refazer a identidade inteira a cada clique de
   * filtro — e, antes disso, a trazer o catálogo completo para a memória do
   * servidor só para descartar quase tudo.
   */
  catalog: { pageSize: number };

  /**
   * A descrição do jogo, escrita no builder (etapa 9): blocos de título +
   * pares subtítulo/texto, desenhados no lugar do grupo "Dúvidas frequentes" padrão.
   * Ausente = o admin não escreveu nenhuma, e as Dúvidas padrão aparecem.
   */
  description?: GameDescriptionGroup[];

  references: {
    title: string;
    ctaLabel: string;
    ctaHref: string;
    items: GameReference[];
  };

  news: {
    title: string;
    items: GameNewsItem[];
    /** Card "VISITAR BLOG" do fim da faixa. Ausente = textos e link padrão. */
    blogCard?: BlogCardTexts;
  };
  faq: FaqGroup[];

  /** Os blocos VISÍVEIS, do topo para o rodapé. Ausente da lista = escondido. */
  sections: GameSectionKey[];

  /**
   * O conteúdo das seções da HOME que a página de jogo também mostra
   * ("CLIENTES 100% SATISFEITOS" e "NOSSAS REVIEWS", 2026-10-06) — os mesmos
   * dados da home, para as duas nunca discordarem.
   */
  showcase: {
    video: ComponentProps<typeof VideoSection>;
    reviews: ComponentProps<typeof ReviewsSection>;
    /**
     * As MESMAS sessões da home para as versões de CELULAR delas
     * (`MobileVideo`/`MobileReviews`, 2026-10-09). O desenho de desktop tem
     * 1820px em coordenadas fixas e não cabe numa tela estreita.
     */
    mobile: { video: SectionView; reviews: SectionView };
  };
};
