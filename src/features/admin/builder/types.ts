import type { ServerPlatform } from "@/features/game/serverPlatform";

/**
 * Tipos do "Builder de Páginas" (Figma 3883:2153).
 *
 * A tela edita um RASCUNHO em memória e grava tudo de uma vez no botão "SALVAR
 * E PUBLICAR PAGE". Por isso existem dois formatos aqui: o que o backend
 * devolve (`BuilderGame`) e o que a tela mantém enquanto a pessoa edita
 * (`Draft`). Eles quase coincidem, e a diferença é toda no que ainda não foi
 * salvo.
 */

import type { GameSectionKey } from "@/features/game/sections";
import type { GamePage } from "@/features/game/types";

/** Item de lista editável — servidor (etapa 6) ou categoria (etapa 7). */
export type BuilderListItem = {
  /**
   * Ausente = item que ainda não existe no banco.
   *
   * É o que diz ao backend se a linha é para criar ou renomear, e é por isso
   * que o rascunho precisa de uma chave própria para o React (`key`): duas
   * linhas novas não têm id e não podem compartilhar chave.
   */
  id?: string;
  label: string;
  /** Só de leitura — o slug é decidido no servidor, a partir do rótulo. */
  slug?: string;
  /** Chave estável de renderização, local à tela. NUNCA vai para o backend. */
  key: string;
  /** Só servidores (2026-11-22): PC / PlayStation / Xbox, que dá o ícone na loja. */
  platform?: ServerPlatform | null;
  /** Servidores (2026-11-22) e categorias (2026-11-30): escondido da loja pelo olho. */
  isHidden?: boolean;
};

export type BuilderBanner = {
  id: string;
  /** Já absoluta, apontando para o backend. */
  imageUrl: string;
  /** Arte do celular (2026-10-16), já absoluta. Nula = usa a do computador. */
  mobileImageUrl?: string | null;
  href?: string | null;
};

/** Uma categoria como o backend a devolve no builder. */
export type BuilderCategoryRow = {
  id: string;
  label: string;
  slug: string;
  position: number;
  parentId?: string | null;
  children?: BuilderCategoryRow[] | null;
  /**
   * Escopo (abas por jogo, 2026-09-28). O Builder edita só as GLOBAIS (os dois
   * nulos); se o backend devolver as de escopo junto, elas ficam de fora do
   * rascunho — reenviá-las como globais seria mudar o escopo delas.
   */
  serverId?: string | null;
  tabId?: string | null;
  /** Oculta da loja pelo olho (2026-11-30). */
  isHidden?: boolean;
};

/**
 * Categoria no rascunho: um item de lista com as subcategorias dentro.
 *
 * Aninhada, e não plana com `parentId`, porque é assim que a tela desenha e o
 * payload viaja — e porque uma subcategoria NOVA ainda não tem id de pai para
 * apontar. Subcategoria não tem `children`: o limite de dois níveis está no
 * próprio tipo.
 */
export type BuilderCategory = BuilderListItem & { children: BuilderListItem[] };

/** O que `GET /api/v1/admin/game-page/:id` devolve. */
export type BuilderGame = {
  id: string;
  slug: string;
  name: string;
  imageUrl?: string | null;
  platforms: string[];
  heading?: string | null;
  serversLabel?: string | null;
  categoriesLabel?: string | null;
  /** JSON no banco (`{ title, items }[]`): lido por `toGameDescription`. */
  descriptionGroups?: unknown;
  /**
   * Origem das notícias da página (2026-11-23, Central → Notícias): `newsAll`
   * = de todos os jogos; `newsGameId` = de outro jogo; nenhum = deste jogo.
   * Ausentes (API antiga, ou nulo apagado pelo interceptor) = padrão.
   */
  newsAll?: boolean;
  newsGameId?: string | null;
  servers: {
    id: string;
    label: string;
    slug: string;
    position: number;
    platform?: ServerPlatform | null;
    isHidden?: boolean;
  }[];
  /**
   * Árvore de dois níveis (contrato C da FASE 4). Aceita raízes com `children`
   * montado OU lista plana com `parentId` — quem resolve é `toCategoryTree`.
   */
  categories: BuilderCategoryRow[];
  banners: {
    id: string;
    imageUrl: string;
    mobileImageUrl?: string | null;
    href?: string | null;
    position: number;
  }[];
  /** Blocos visíveis, na ordem. Vazio = não personalizado. */
  sectionOrder?: string[] | null;
};

/** Uma linha da tela de escolha de jogo. */
export type BuilderGameSummary = {
  id: string;
  slug: string;
  name: string;
  imageUrl?: string | null;
  productCount: number;
  /** Escondido do site (2026-11-17): continua aqui no painel. */
  isHidden: boolean;
  /** Em alta (2026-12-16): fogo ao lado do nome nos menus de jogos. */
  isHot: boolean;
};

/** Teto de banners por jogo (slider) — espelha o `MAX_BANNERS` do backend. */
export const MAX_BANNERS = 10;

/** Um par subtítulo/texto da descrição, no rascunho. */
export type DescriptionDraftItem = {
  key: string;
  subtitle: string;
  text: string;
};

/** Um bloco da descrição (título + pares), no rascunho. */
export type DescriptionDraftGroup = {
  key: string;
  title: string;
  items: DescriptionDraftItem[];
};

/**
 * O estado que a tela edita.
 *
 * `heading`, `serversLabel` e `categoriesLabel` são STRING e não
 * `string | null`: no formulário, "não personalizado" e "apagado" são a mesma
 * caixa vazia, e quem traduz vazio para nulo é o backend (ver `blankToNull`).
 * Carregar `null` como `""` é o que faz o campo aparecer com o texto derivado
 * como placeholder em vez de com a palavra "null" dentro.
 *
 * As imagens NÃO estão aqui: elas sobem na hora em que o arquivo é escolhido, e
 * o rascunho só guarda o resultado (`imageUrl`, `banners`). Ver `actions.ts`.
 */
export type Draft = {
  name: string;
  /** Link da página (`/games/<slug>`), editável na etapa 4 desde 2026-09-25. */
  slug: string;
  heading: string;
  serversLabel: string;
  categoriesLabel: string;
  /** Etapa 9 — blocos título + pares. `key` é só do React; nunca vai ao servidor. */
  descriptionGroups: DescriptionDraftGroup[];
  servers: BuilderListItem[];
  categories: BuilderCategory[];
  /**
   * Etapa 10 — os blocos VISÍVEIS, na ordem.
   *
   * Sempre resolvido (nunca vazio) no rascunho: a tela precisa de uma lista
   * concreta para desenhar. Quem traduz "vazio no banco" em "ordem padrão" é
   * `resolveSectionOrder`, na entrada.
   */
  sectionOrder: GameSectionKey[];
  /** Resultado dos uploads já feitos — não participa do salvamento. */
  imageUrl: string | null;
  banners: BuilderBanner[];
};

/**
 * O que a maquete desenha e o builder NÃO edita.
 *
 * Referências, notícias, FAQ e a moeda de fidelidade vêm do conteúdo editorial
 * e da tela "Edição de sessões", iguais para todo jogo. Chegam PRONTOS do
 * servidor para a pré-visualização usar os componentes DE VERDADE em vez de
 * desenhar retângulos rotulados no lugar deles.
 */
export type BuilderShared = {
  references: GamePage["references"];
  news: GamePage["news"];
  faq: GamePage["faq"];
  coin: GamePage["identity"]["coin"];
};

/** Categoria GLOBAL: sem servidor e sem aba. Ver `BuilderCategoryRow`. */
export function isGlobalCategory(row: {
  serverId?: string | null;
  tabId?: string | null;
}): boolean {
  return !row.serverId && !row.tabId;
}
