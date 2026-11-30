import { z } from "zod";
import {
  CONTENT_IMAGE,
  MAX_SECTION_BODY,
  SECTION_MARKERS,
  SECTION_MARKER_COLORS,
  bodyImagesAllowed,
  type ServiceSection,
} from "@/features/game/sectionContent";

/**
 * Abas por jogo (contrato `.claude/context/game-tabs.md`, 2026-09-28) — tipos,
 * limites e validação. Módulo PURO: a tela (client component) e as server
 * actions importam daqui, então nada de `serverApi` neste arquivo.
 *
 * Os limites espelham os do backend (label 1–60, slug `^[a-z0-9-]{1,60}$`,
 * link interno ou https, textos ≤ 10 seções × 20 itens). Validar aqui é UX e
 * primeira barreira; quem decide é o DTO do backend.
 */

/** Contrato v2 (`game-tabs-v2.md`, 2026-09-30): + QUANTITY, PACKAGES, SELL. */
export const TAB_LAYOUT_VALUES = ["CATALOG", "SERVICE", "QUANTITY", "PACKAGES", "SELL", "LINK"] as const;

export type TabLayout = (typeof TAB_LAYOUT_VALUES)[number];

/** Formato v2 (2026-10-16): título, texto formatado, marcador e imagem — ver `sectionContent.ts`. */
export type TabSection = ServiceSection;

/** `GameTabDto` do contrato. */
export type GameTab = {
  id: string;
  slug: string;
  label: string;
  /** Cru, como o backend guarda: `/uploads/tabs/...` ou `/icons/game/tab-*.svg`. */
  iconUrl: string | null;
  layout: TabLayout;
  linkHref: string | null;
  content: { sections: TabSection[] } | null;
  position: number;
  isActive: boolean;
  productCount: number;
  /** Servidores onde aparece (2026-11-17); vazio/ausente = todos. */
  serverIds?: string[];
  /** Título e descrição no Google (2026-11-27); vazio/ausente = automático. */
  seoTitle?: string | null;
  seoDescription?: string | null;
};

/**
 * Tetos do SEO da aba — os mesmos do backend (`VarChar(120)`/`VarChar(320)`).
 * O Google corta o título em ~60 caracteres e a descrição em ~155; o teto é
 * maior para não brigar com quem escreve, e a tela mostra o contador.
 */
export const SEO_TITLE_MAX = 120;
export const SEO_DESCRIPTION_MAX = 320;
/** Até onde o Google costuma mostrar — a partir daí o contador fica amarelo. */
export const SEO_TITLE_IDEAL = 60;
export const SEO_DESCRIPTION_IDEAL = 155;

/** Texto de uma linha, sem caractere de controle; vazio = `null` (automático). */
const seoText = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .max(max, `Use no máximo ${max} caracteres.`)
        .regex(/^[^\u0000-\u001f\u007f]*$/, "O texto não pode ter caracteres de controle."),
    )
    .transform((value) => (value === "" ? null : value))
    .nullable();

/** Os 6 layouts, com o nome em português e uma linha do que a aba mostra na loja. */
export const TAB_LAYOUTS: readonly { value: TabLayout; label: string; hint: string }[] = [
  { value: "CATALOG", label: "Catálogo", hint: "Grade de produtos (moedas, itens, builds...)." },
  { value: "SERVICE", label: "Serviço", hint: "Textos à esquerda + card configurador de preço (carry)." },
  { value: "QUANTITY", label: "Quantidade (Gold)", hint: "Botões de quantidade pronta + quantidade livre + card de preço." },
  { value: "PACKAGES", label: "Pacotes", hint: "Cards com tópicos e botão CONTINUAR, que abre o configurador (boosting, mentoria)." },
  { value: "SELL", label: "Venda pra nós", hint: "Formulário de venda dentro da página do jogo. Sem produtos." },
  { value: "LINK", label: "Link", hint: "Leva para outra página (fidelidade, /venda...). Sem produtos." },
];

export function layoutLabel(layout: TabLayout): string {
  return TAB_LAYOUTS.find((option) => option.value === layout)?.label ?? layout;
}

/** Layouts que recebem produto (e categorias). LINK só navega; SELL é o formulário de venda. */
export const PRODUCT_LAYOUTS: readonly TabLayout[] = ["CATALOG", "SERVICE", "QUANTITY", "PACKAGES"];

export function isProductTab(tab: Pick<GameTab, "layout">): boolean {
  return PRODUCT_LAYOUTS.includes(tab.layout);
}

/**
 * Layouts com os textos da aba (`content`). CATÁLOGO entrou em 2026-11-17
 * (pedido do usuário): o texto aparece embaixo da grade de produtos.
 */
export const CONTENT_LAYOUTS: readonly TabLayout[] = ["CATALOG", "SERVICE", "QUANTITY", "PACKAGES"];

export function hasTabContent(layout: TabLayout): boolean {
  return CONTENT_LAYOUTS.includes(layout);
}

/**
 * Abas de preço COTADO (configurador + `pricing`). Antes de 2026-11-17 era o
 * mesmo conjunto de `CONTENT_LAYOUTS`; o Catálogo ganhou textos sem virar cotado.
 */
export const QUOTED_LAYOUTS: readonly TabLayout[] = ["SERVICE", "QUANTITY", "PACKAGES"];

export function isQuotedLayout(layout: TabLayout): boolean {
  return QUOTED_LAYOUTS.includes(layout);
}

/**
 * Formato fechado de todo id que vai para o CAMINHO da URL do backend. Sem ele
 * um `../` vindo do cliente viraria outra rota no `fetch` (que normaliza o
 * caminho) — com a sessão de admin de quem chamou.
 */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

export function isValidId(id: unknown): id is string {
  return typeof id === "string" && ID_PATTERN.test(id);
}

/**
 * URL do ícone para o `<Image>`.
 *
 * Upload mora no BACKEND (`/uploads/tabs/x.webp`) e servido pelo Next daria 404;
 * os ícones padrão (`/icons/game/tab-*.svg`) moram no PRÓPRIO front. Mesma
 * conversão de `productImage`, repetida aqui porque este módulo é importado
 * pelo navegador e `lib/publicApi` não deve ir junto.
 */
/**
 * Ícone de reserva de uma aba sem ícone salvo — o do modelo com esse slug ou o
 * do layout. Espelha `defaultTabIcon` do backend (que já grava isso na criação
 * desde 2026-09-30) e o fallback da vitrine; serve às abas criadas antes disso.
 */
const MODEL_ICON_SLUGS = new Set(["moedas", "itens", "gold", "builds", "boosting", "carry", "mentoria", "venda", "fidelidade"]);
const LAYOUT_ICON: Record<TabLayout, string> = {
  CATALOG: "/icons/game/tab-moedas.svg",
  SERVICE: "/icons/game/tab-boosting.svg",
  QUANTITY: "/icons/game/tab-gold.svg",
  PACKAGES: "/icons/game/tab-itens.svg",
  SELL: "/icons/game/tab-venda.svg",
  LINK: "/icons/game/tab-venda.svg",
};

export function defaultTabIcon(slug: string, layout: TabLayout): string {
  return MODEL_ICON_SLUGS.has(slug) ? `/icons/game/tab-${slug}.svg` : LAYOUT_ICON[layout];
}

export function tabIconSrc(iconUrl: string | null | undefined): string | null {
  if (!iconUrl) return null;
  if (iconUrl.startsWith("https://") || iconUrl.startsWith("http://")) return iconUrl;
  if (!iconUrl.startsWith("/uploads/")) return iconUrl;
  const base = process.env.NEXT_PUBLIC_API_URL ?? "";
  const origin = base.replace(/\/api\/v\d+\/?$/, "").replace(/\/$/, "");
  return `${origin}${iconUrl}`;
}

// ── Validação ───────────────────────────────────────────────────────────────

const label = z
  .string()
  .trim()
  .min(1, "Dê um nome à aba.")
  .max(60, "O nome da aba pode ter no máximo 60 caracteres.");

const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]{1,60}$/, "O endereço da aba só aceita letras minúsculas, números e hífen (até 60).");

/**
 * Caminho interno (`/venda`) ou `https://`. `javascript:`, `//outro-site` e
 * `http://` ficam de fora — link de aba é clicado por cliente, e é o formato
 * clássico de open redirect/XSS armazenado.
 */
const linkHref = z
  .string()
  .trim()
  .max(300, "O link pode ter no máximo 300 caracteres.")
  .refine(
    (value) => /^\/[a-z0-9/_-]*$/.test(value) || /^https:\/\/[^\s<>"']+$/.test(value),
    "Use um caminho do site (ex.: /venda) ou um endereço https://.",
  );

/**
 * Seção da coluna esquerda. Título e itens são texto PURO; o `body` é o
 * Markdown RESTRITO da loja, com imagem só do próprio painel. A vitrine nunca
 * desenha nada disso como HTML.
 */
const sectionSchema = z
  .object({
    title: z.string().trim().max(200, "O título de uma seção pode ter no máximo 200 caracteres."),
    items: z
      .array(z.string().trim().min(1).max(2_000, "Cada item pode ter no máximo 2.000 caracteres."))
      .max(100, "Cada seção pode ter no máximo 100 itens.")
      .default([]),
    body: z
      .string()
      .trim()
      .max(MAX_SECTION_BODY, "O texto de uma seção pode ter no máximo 20.000 caracteres.")
      .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), "O texto tem um caractere inválido.")
      .refine(bodyImagesAllowed, "Use o botão Imagem ou um link direto do Imgur (i.imgur.com/….png).")
      .optional(),
    marker: z.enum(SECTION_MARKERS).optional(),
    markerColor: z.enum(SECTION_MARKER_COLORS).optional(),
    markerIcon: z.string().regex(CONTENT_IMAGE, "Envie o ícone dos itens pelo painel.").optional(),
  })
  .refine((section) => section.title || section.items.length > 0 || section.body, {
    message: "Toda seção de texto precisa de um título ou de um texto.",
  });

export const tabContentSchema = z.object({
  // Tetos altos (2026-10-06): espelham o `GameTabContentDto` do backend.
  sections: z.array(sectionSchema).max(30, "No máximo 30 seções de texto."),
});

export type TabContent = z.infer<typeof tabContentSchema>;

export const createTabSchema = z
  .object({
    label,
    slug: slug.optional(),
    layout: z.enum(TAB_LAYOUT_VALUES, { message: "Escolha o layout da aba." }),
    linkHref: linkHref.optional(),
    content: tabContentSchema.optional(),
    isActive: z.boolean().optional(),
    // Criada com um servidor escolhido na Central = nasce só nele (2026-11-17).
    serverIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, "Servidor inválido.")).max(200).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.layout === "LINK" && !value.linkHref) {
      ctx.addIssue({ code: "custom", path: ["linkHref"], message: "Aba de link precisa do endereço." });
    }
    if (value.layout !== "LINK" && value.linkHref) {
      ctx.addIssue({ code: "custom", path: ["linkHref"], message: "Só aba de link tem endereço." });
    }
    if (!hasTabContent(value.layout) && value.content) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Abas de link e de venda não têm textos.",
      });
    }
  });

export type CreateTabInput = z.input<typeof createTabSchema>;

/**
 * PATCH parcial. `linkHref`/`content` com `null` limpam.
 *
 * O LAYOUT passou a ser editável (v2, 2026-09-30: jogos antigos têm GOLD como
 * Catálogo e VENDA como Link, e o admin troca na tela). Quem decide se a troca
 * pode é o BACKEND, que conhece os produtos da aba: virar LINK/SELL com
 * produto dentro é recusado com a mensagem dele, que a tela mostra como veio.
 *
 * Quando o layout vem junto, a coerência (link só LINK, textos só nos layouts
 * de `CONTENT_LAYOUTS`) é conferida aqui também; sem ele, só o backend sabe o
 * layout gravado — a action não faz uma leitura extra só para isso.
 */
export const updateTabSchema = z
  .object({
    label: label.optional(),
    slug: slug.optional(),
    layout: z.enum(TAB_LAYOUT_VALUES, { message: "Layout de aba inválido." }).optional(),
    linkHref: linkHref.nullable().optional(),
    content: tabContentSchema.nullable().optional(),
    isActive: z.boolean().optional(),
    // Servidores onde a aba aparece (2026-11-17); quem confere se são do jogo é o backend.
    serverIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, "Servidor inválido.")).max(200).optional(),
    // SEO da aba (2026-11-27); vazio/null = volta ao automático.
    seoTitle: seoText(SEO_TITLE_MAX).optional(),
    seoDescription: seoText(SEO_DESCRIPTION_MAX).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.layout === undefined) return;
    if (value.layout === "LINK" && value.linkHref === null) {
      ctx.addIssue({ code: "custom", path: ["linkHref"], message: "Aba de link precisa do endereço." });
    }
    if (value.layout !== "LINK" && value.linkHref) {
      ctx.addIssue({ code: "custom", path: ["linkHref"], message: "Só aba de link tem endereço." });
    }
    if (!hasTabContent(value.layout) && value.content) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Abas de link e de venda não têm textos.",
      });
    }
  });

export type UpdateTabInput = z.input<typeof updateTabSchema>;

/** Árvore de categorias de um escopo (servidor + aba), como o backend devolve. */
export type ScopedCategoryRow = {
  id: string;
  label: string;
  slug: string;
  position: number;
  parentId?: string | null;
  children?: ScopedCategoryRow[] | null;
  /** Oculta da loja pelo olho (2026-11-30). */
  isHidden?: boolean;
};
