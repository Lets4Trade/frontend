"use server";

import { splitName } from "@/features/game/nameBreak";
import { getSessionRole } from "@/features/auth/session";
import { canAccess } from "@/features/admin/permissions";
import { revalidatePath } from "next/cache";
import { apiDelete, apiPatchFormData, apiPost, apiPostFormData, apiPut } from "@/lib/serverApi";
import { MAX_IMAGE_BYTES } from "../games/options";
import { MAX_DISCOUNT_PERCENT } from "@/features/game/discount";
import { isPriceCents, pricingSchema, type Pricing } from "@/features/pricing/quote";
import { MAX_DUPLICATE_BATCH, MAX_PRICE_BATCH, MAX_PRICE_CENTS, NAME_MAX, parseNameInput, type RowChange } from "./prices";
import { createProductSchema, highlightsSchema, MAX_MIN_UNITS } from "./schema";
import { tabContentSchema, type TabContent } from "../games/tabs/types";

/**
 * Cadastro de produto — "SALVAR E ANUNCIAR" (Figma 3806:7072).
 *
 * Mesmas regras do cadastro de jogo: sai daqui como `multipart/form-data`
 * porque leva a arte junto, e vai pelo SERVIDOR porque o token é cookie
 * `httpOnly` que a página não alcança.
 *
 * O `FormData` do formulário NÃO é reencaminhado como veio — montamos um novo
 * só com os campos que o backend declara, então um campo extra injetado na
 * página não viaja junto.
 *
 * A conferência de papel aqui é a terceira, e a menos importante: o layout já
 * barrou a navegação e o `RolesGuard` vai barrar a chamada. Está aqui porque
 * server action é um ENDEREÇO PÚBLICO — o Next expõe uma rota para ela, e essa
 * rota não passa pelo layout que protege a página.
 */

export type CreateProductResult =
  | { ok: true; name: string; gameName: string }
  | {
      ok: false;
      reason: "unauthenticated" | "forbidden" | "invalid" | "error";
      message?: string;
    };

/**
 * Preço 0 recusado (2026-11-09): só vale em aba cotada (Serviço, Pacotes,
 * Quantidade — 2026-11-11), e quem sabe a aba é o
 * backend. A mensagem dele não é repassada (ver abaixo), então o motivo mais
 * provável de um 400 com preço 0 é dito daqui.
 */
const ZERO_PRICE_REFUSED = "Informe o preço do produto.";

export async function createProductAction(
  form: FormData,
): Promise<CreateProductResult> {
  const role = await getSessionRole();
  if (role === null) return { ok: false, reason: "unauthenticated" };
  if (!canAccess(role, "catalog")) return { ok: false, reason: "forbidden" };

  const parsed = createProductSchema.safeParse({
    gameId: form.get("gameId"),
    name: form.get("name"),
    nameEn: form.get("nameEn") ?? "",
    priceCents: form.get("priceCents"),
    discountPercent: form.get("discountPercent") || 0,
    minUnits: form.get("minUnits") || 1,
    tabId: form.get("tabId"),
    serverId: form.get("serverId") ?? "",
    categoryId: form.get("categoryId") ?? "",
    badgeText: form.get("badgeText") ?? "",
    extraCategoryIds: form.get("extraCategoryIds") ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid",
      message: parsed.error.issues[0]?.message,
    };
  }

  const pricing = readPricing(form);
  if (!pricing.ok) return { ok: false, reason: "invalid", message: pricing.message };
  const highlights = readHighlights(form);
  if (!highlights.ok) return { ok: false, reason: "invalid", message: highlights.message };
  const content = readContent(form);
  if (!content.ok) return { ok: false, reason: "invalid", message: content.message };

  const payload = new FormData();
  payload.set("gameId", parsed.data.gameId);
  payload.set("name", parsed.data.name);
  if (parsed.data.nameEn) payload.set("nameEn", parsed.data.nameEn);
  // Quebra do título (2026-11-17): no cadastro, só quando há.
  const createBreak = readNameBreak(form, parsed.data.name);
  if (createBreak !== null) payload.set("nameBreak", String(createBreak));
  // Selo e categorias extras (2026-11-04): no cadastro, só quando há.
  if (parsed.data.badgeText) payload.set("badgeText", parsed.data.badgeText);
  // "Consulte aqui" (2026-11-17): no cadastro, só quando marcado.
  if (readConsultOnly(form)) payload.set("consultOnly", "true");
  // Oculto do site (2026-11-17): no cadastro, só quando marcado.
  if (form.get("isHidden") === "true") payload.set("isHidden", "true");
  // Quantidade mínima (2026-11-17): no cadastro, só quando passa de 1.
  if (parsed.data.minUnits > 1) payload.set("minUnits", String(parsed.data.minUnits));
  if (parsed.data.extraCategoryIds.length > 0) {
    payload.set("extraCategoryIds", JSON.stringify(parsed.data.extraCategoryIds));
  }
  // Inteiro de centavos até o fim. O `Decimal` só nasce na borda do banco, no
  // `ProductsService` — em nenhum ponto do caminho o preço passa por float.
  payload.set("priceCents", String(parsed.data.priceCents));
  // Desconto do pacote: no cadastro, só quando há.
  if (parsed.data.discountPercent > 0) payload.set("discountPercent", String(parsed.data.discountPercent));
  // Sem plataforma (2026-10-08): o backend usa a primeira do jogo.
  // A aba do jogo — "tipo de produto" não existe mais (FASE 5).
  payload.set("tabId", parsed.data.tabId);
  // Cadastro: só vai quando há regra (aba SERVIÇO). `null` num cadastro seria
  // o mesmo que não mandar.
  if (pricing.value) payload.set("pricing", JSON.stringify(pricing.value));
  // Tópicos do card (aba PACOTES). Em multipart vão como TEXTO com o JSON da
  // lista dentro — mesmo formato do `pricing`.
  if (highlights.value !== undefined) payload.set("highlights", JSON.stringify(highlights.value));
  // Textos da página do pacote (2026-10-01): no cadastro, só quando há.
  if (content.value) payload.set("content", JSON.stringify(content.value));
  // Só manda se houver: o DTO trata ausente e vazio da mesma forma, mas mandar
  // string vazia deixaria o campo parecer preenchido em qualquer log.
  if (parsed.data.serverId !== "") payload.set("serverId", parsed.data.serverId);
  if (parsed.data.categoryId !== "") {
    payload.set("categoryId", parsed.data.categoryId);
  }

  const image = form.get("image");
  if (image instanceof File && image.size > 0) {
    if (image.size > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        reason: "invalid",
        message: "A imagem precisa ter no máximo 5 MB.",
      };
    }
    payload.set("image", image, image.name);
  }
  const bannerError = attachBanner(form, payload);
  if (bannerError) return bannerError;

  const response = await apiPostFormData<{
    name: string;
    game: { name: string };
  }>("/admin/products", payload);

  if (!response.ok) {
    if (response.reason === "unauthenticated") {
      return { ok: false, reason: "unauthenticated" };
    }
    if (response.status === 403) return { ok: false, reason: "forbidden" };
    if (response.status === 400 || response.status === 404) {
      // A mensagem do backend não é repassada: ela pode ecoar o que foi
      // enviado, e texto do cliente renderizado de volta é como um payload
      // chega ao navegador de quem administra.
      return {
        ok: false,
        reason: "invalid",
        message:
          parsed.data.priceCents === 0
            ? ZERO_PRICE_REFUSED
            : "O servidor recusou os dados. Confira se a plataforma, o servidor, a aba e a categoria pertencem ao jogo escolhido.",
      };
    }
    return { ok: false, reason: "error" };
  }

  // A listagem do painel é server component: sem invalidar, voltar para ela
  // logo depois de cadastrar podia mostrar a lista do cache, sem o produto novo
  // — o `update` e o `delete` já faziam isto, o cadastro não.
  revalidatePath("/admin/produtos");
  return {
    ok: true,
    name: response.data.name,
    gameName: response.data.game.name,
  };
}

/**
 * Lixeira do card (Figma 3805:6646).
 *
 * DESATIVA o produto — o backend faz `isActive = false`, não apaga a linha. O
 * `revalidatePath` é o que faz o card sumir da tela: a listagem é server
 * component, então sem invalidar o cache da rota a página voltaria do cache com
 * o produto ainda lá.
 */
export async function deleteProductAction(
  id: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const role = await getSessionRole();
  if (!canAccess(role, "catalog")) {
    return { ok: false, message: "Sua conta não tem permissão para excluir produtos." };
  }

  if (!isValidId(id)) return { ok: false, message: "Produto inválido." };

  const response = await apiDelete(`/admin/products/${encodeURIComponent(id)}`);
  if (!response.ok) {
    return {
      ok: false,
      message:
        response.status === 404
          ? "Este produto já não existe."
          : "Não conseguimos excluir agora. Tente novamente em instantes.",
    };
  }

  revalidatePath("/admin/produtos");
  return { ok: true };
}

/**
 * "Reativar" dos desativados na Central do jogo — desfaz a lixeira.
 * Revalida as duas árvores: a Central (`/admin/jogos/...`) e a listagem.
 */
export async function reactivateProductAction(
  id: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const role = await getSessionRole();
  if (!canAccess(role, "catalog")) {
    return { ok: false, message: "Sua conta não tem permissão para reativar produtos." };
  }

  if (!isValidId(id)) return { ok: false, message: "Produto inválido." };

  const response = await apiPost(`/admin/products/${encodeURIComponent(id)}/reactivate`, {});
  if (!response.ok) {
    return {
      ok: false,
      message:
        response.status === 404
          ? "Este produto já não existe."
          : response.status === 400
            ? "O jogo deste produto está desativado. Reative o jogo antes."
            : "Não conseguimos reativar agora. Tente novamente em instantes.",
    };
  }

  revalidatePath("/admin/jogos", "layout");
  revalidatePath("/admin/produtos", "layout");
  return { ok: true };
}

/**
 * Lápis do card: salva a edição.
 *
 * O `gameId` NÃO viaja — trocar o jogo mudaria junto o significado de
 * plataforma, servidor e tipo, e o `UpdateProductDto` do backend nem o aceita.
 *
 * A imagem só vai quando o admin anexou uma nova. Sem arquivo, o campo fica de
 * fora do corpo e o backend mantém a arte que já existia: salvar o formulário
 * sem mexer na imagem não pode apagar a que estava lá.
 */
export async function updateProductAction(
  id: string,
  form: FormData,
): Promise<CreateProductResult> {
  const role = await getSessionRole();
  if (role === null) return { ok: false, reason: "unauthenticated" };
  if (!canAccess(role, "catalog")) return { ok: false, reason: "forbidden" };
  if (!isValidId(id)) return { ok: false, reason: "invalid", message: "Produto inválido." };

  // `gameId` fica de FORA: o produto já tem jogo, o backend não aceita trocá-lo
  // no PATCH, e o campo nem viaja (o select está desabilitado na tela).
  const parsed = createProductSchema
    .omit({ gameId: true })
    .safeParse({
      name: form.get("name"),
      nameEn: form.get("nameEn") ?? "",
      priceCents: form.get("priceCents"),
      discountPercent: form.get("discountPercent") || 0,
      minUnits: form.get("minUnits") || 1,
      tabId: form.get("tabId"),
      serverId: form.get("serverId") ?? "",
      categoryId: form.get("categoryId") ?? "",
      badgeText: form.get("badgeText") ?? "",
      extraCategoryIds: form.get("extraCategoryIds") ?? "",
    });

  if (!parsed.success) {
    return { ok: false, reason: "invalid", message: parsed.error.issues[0]?.message };
  }

  const pricing = readPricing(form);
  if (!pricing.ok) return { ok: false, reason: "invalid", message: pricing.message };
  const highlights = readHighlights(form);
  if (!highlights.ok) return { ok: false, reason: "invalid", message: highlights.message };
  const content = readContent(form);
  if (!content.ok) return { ok: false, reason: "invalid", message: content.message };

  const payload = new FormData();
  payload.set("name", parsed.data.name);
  // Sempre vai na edição: vazio APAGA o nome em inglês (o backend grava null).
  payload.set("nameEn", parsed.data.nameEn);
  // Quebra do título vai SEMPRE na edição: vazio tira (o card volta a uma linha).
  const editBreak = readNameBreak(form, parsed.data.name);
  payload.set("nameBreak", editBreak === null ? "" : String(editBreak));
  // Selo e extras (2026-11-04) vão SEMPRE na edição: vazio tira o selo, lista
  // vazia tira todas as extras (o backend substitui a lista inteira).
  payload.set("badgeText", parsed.data.badgeText);
  // "Consulte aqui" vai SEMPRE na edição: desmarcar (ou mudar de aba) desliga.
  payload.set("consultOnly", readConsultOnly(form) ? "true" : "false");
  // Oculto do site (2026-11-17) vai SEMPRE na edição: desmarcar mostra de novo.
  payload.set("isHidden", form.get("isHidden") === "true" ? "true" : "false");
  // Quantidade mínima vai SEMPRE na edição: vazio (ou aba sem o campo) volta a 1.
  payload.set("minUnits", String(parsed.data.minUnits));
  payload.set("extraCategoryIds", JSON.stringify(parsed.data.extraCategoryIds));
  payload.set("priceCents", String(parsed.data.priceCents));
  // Na edição vai SEMPRE: 0 tira o desconto (inclusive de quem saiu do catálogo).
  payload.set("discountPercent", String(parsed.data.discountPercent));
  // Plataforma não viaja na edição: o backend mantém a que o produto tem.
  payload.set("tabId", parsed.data.tabId);
  // Na edição `null` LIMPA a regra (produto que passou de uma aba SERVIÇO para
  // uma CATÁLOGO); ausente mantém.
  if (pricing.value !== undefined) {
    payload.set("pricing", pricing.value === null ? "null" : JSON.stringify(pricing.value));
  }
  // Tópicos: ausente mantém; `[]` limpa (produto que saiu de uma aba PACOTES).
  if (highlights.value !== undefined) payload.set("highlights", JSON.stringify(highlights.value));
  // Textos do pacote: ausente mantém; `null` limpa (volta aos textos da aba).
  if (content.value !== undefined) {
    payload.set("content", content.value === null ? "null" : JSON.stringify(content.value));
  }
  // Na EDIÇÃO os dois vão SEMPRE, inclusive vazios — diferente do cadastro.
  // No PATCH, ausente significa "manter" e `""` significa "remover" (o backend
  // grava nulo). Omitir o vazio, como o cadastro faz, deixava o admin sem jeito
  // de TIRAR o servidor ou a categoria de um produto: o select voltava para
  // "nenhum", salvava, e o valor antigo continuava lá (2026-09-25).
  payload.set("serverId", parsed.data.serverId);
  payload.set("categoryId", parsed.data.categoryId);

  const image = form.get("image");
  if (image instanceof File && image.size > 0) {
    if (image.size > MAX_IMAGE_BYTES) {
      return { ok: false, reason: "invalid", message: "A imagem precisa ter no máximo 5 MB." };
    }
    payload.set("image", image, image.name);
  }
  const bannerError = attachBanner(form, payload);
  if (bannerError) return bannerError;

  const response = await apiPatchFormData<{ name: string; game: { name: string } }>(
    `/admin/products/${encodeURIComponent(id)}`,
    payload,
  );

  if (!response.ok) {
    if (response.reason === "unauthenticated") return { ok: false, reason: "unauthenticated" };
    if (response.status === 403) return { ok: false, reason: "forbidden" };
    if (response.status === 400 || response.status === 404) {
      return {
        ok: false,
        reason: "invalid",
        message:
          parsed.data.priceCents === 0
            ? ZERO_PRICE_REFUSED
            : "O servidor recusou os dados. Confira os campos e tente de novo.",
      };
    }
    return { ok: false, reason: "error" };
  }

  revalidatePath("/admin/produtos");
  return { ok: true, name: response.data.name, gameName: response.data.game.name };
}

/**
 * "Organizar ordem": grava a ordem da aba na vitrine (2026-09-24). O 1º id vira
 * o primeiro produto; os que não vierem voltam a "não organizado".
 *
 * A vitrine lê o catálogo sem cache (`no-store`), então a nova ordem aparece na
 * próxima visita sem precisar derrubar etiqueta nenhuma.
 */
export async function saveProductOrderAction(
  gameId: string,
  /** A aba do jogo (`tabId`, abas por jogo 2026-09-28). */
  tabId: string,
  ids: string[],
  /**
   * Ordem PRÓPRIA de uma categoria/subcategoria (2026-11-18). Ausente = a ordem
   * da aba inteira.
   */
  categoryId?: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const role = await getSessionRole();
  if (!canAccess(role, "catalog")) {
    return { ok: false, message: "Sua conta não tem permissão para organizar produtos." };
  }
  if (!isValidId(tabId)) {
    return { ok: false, message: "Aba inválida." };
  }
  if (categoryId !== undefined && !isValidId(categoryId)) {
    return { ok: false, message: "Categoria inválida." };
  }
  if (
    typeof gameId !== "string" ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > MAX_PRICE_BATCH ||
    !ids.every((id) => typeof id === "string")
  ) {
    return { ok: false, message: "Lista de produtos inválida." };
  }

  // Remontado: só os campos do `SaveProductOrderDto` viajam.
  const response = await apiPut("/admin/products/order", {
    gameId,
    tabId,
    ids: [...ids],
    ...(categoryId ? { categoryId } : {}),
  });
  if (!response.ok) {
    return {
      ok: false,
      message:
        response.status === 400 && response.message
          ? response.message
          : "Não conseguimos salvar a ordem agora. Tente novamente em instantes.",
    };
  }

  revalidatePath("/admin/produtos");
  return { ok: true };
}

/**
 * "Editar preços" (2026-10-01): vários preços de um jogo numa gravação só.
 * Desde 2026-11-04 a mesma linha também troca NOME e CATEGORIA.
 *
 * Tudo ou nada no backend: cada item leva o que a tela leu, e se algo mudou no
 * meio do caminho a resposta é 409 com os nomes — essa mensagem é repassada
 * como veio, porque é ela que diz o que conferir.
 */
export async function saveProductPricesAction(
  gameId: string,
  items: RowChange[],
): Promise<{ ok: true; saved: number } | { ok: false; message: string }> {
  const role = await getSessionRole();
  if (!canAccess(role, "catalog")) {
    return { ok: false, message: "Sua conta não tem permissão para alterar produtos." };
  }
  if (
    !isValidId(gameId) ||
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > MAX_PRICE_BATCH ||
    !items.every(isValidRowChange)
  ) {
    return { ok: false, message: "Lista de alterações inválida." };
  }

  // Remontado: só os campos do `SaveProductPricesDto` viajam, e só os que a
  // linha troca (ausente = o backend não mexe).
  const response = await apiPut<{ saved: number }>("/admin/products/prices", {
    gameId,
    items: items.map((item) => ({
      id: item.id,
      expectedPriceCents: item.expectedPriceCents,
      ...(item.priceCents === undefined ? {} : { priceCents: item.priceCents }),
      ...(item.name === undefined ? {} : { name: item.name.trim(), expectedName: item.expectedName }),
      ...(item.categoryId === undefined
        ? {}
        : { categoryId: item.categoryId, expectedCategoryId: item.expectedCategoryId ?? null }),
      // Oculto do site e excluir (2026-11-17).
      ...(item.hidden === undefined ? {} : { hidden: item.hidden }),
      // "Consulte aqui" (2026-12-07).
      ...(item.consultOnly === undefined ? {} : { consultOnly: item.consultOnly }),
      ...(item.remove === true ? { remove: true } : {}),
      // Quantidade mínima (2026-11-26), com a lida como trava.
      ...(item.minUnits === undefined ? {} : { minUnits: item.minUnits, expectedMinUnits: item.expectedMinUnits }),
      // Desconto (2026-11-30), com o lido como trava.
      ...(item.discountPercent === undefined
        ? {}
        : { discountPercent: item.discountPercent, expectedDiscountPercent: item.expectedDiscountPercent }),
      // Servidor (2026-11-30), com o lido como trava.
      ...(item.serverId === undefined ? {} : { serverId: item.serverId, expectedServerId: item.expectedServerId ?? null }),
    })),
  });
  if (!response.ok) {
    return {
      ok: false,
      message:
        (response.status === 409 || response.status === 400) && response.message
          ? response.message
          : "Não conseguimos salvar agora. Tente novamente em instantes.",
    };
  }

  revalidatePath("/admin/produtos", "layout");
  revalidatePath("/admin/jogos", "layout");
  return { ok: true, saved: response.data?.saved ?? items.length };
}

/** Uma linha do lote, conferida campo a campo (vem do cliente). */
function isValidRowChange(value: unknown): value is RowChange {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  // Até 2 casas em centavos (2026-11-09): R$ 0,035 = 3,5.
  const cents = (v: unknown, min: number) => isPriceCents(v) && v >= min && v <= MAX_PRICE_CENTS;
  const optionalId = (v: unknown) => v === null || isValidId(v);
  if (!isValidId(item.id) || !cents(item.expectedPriceCents, 0)) return false;
  if (item.priceCents !== undefined && !cents(item.priceCents, 0.01)) return false;
  if (item.name !== undefined) {
    if (typeof item.name !== "string" || parseNameInput(item.name) === null) return false;
    if (typeof item.expectedName !== "string" || item.expectedName.length > NAME_MAX) return false;
  }
  if (item.categoryId !== undefined) {
    if (!optionalId(item.categoryId)) return false;
    if (item.expectedCategoryId !== undefined && !optionalId(item.expectedCategoryId)) return false;
  }
  if (item.hidden !== undefined && typeof item.hidden !== "boolean") return false;
  if (item.consultOnly !== undefined && typeof item.consultOnly !== "boolean") return false;
  if (item.remove !== undefined && item.remove !== true) return false;
  const units = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_MIN_UNITS;
  if (item.minUnits !== undefined && (!units(item.minUnits) || !units(item.expectedMinUnits))) return false;
  if (item.serverId !== undefined && (!isValidId(item.serverId) || !optionalId(item.expectedServerId))) return false;
  const percent = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_DISCOUNT_PERCENT;
  if (item.discountPercent !== undefined && (!percent(item.discountPercent) || !percent(item.expectedDiscountPercent))) {
    return false;
  }
  return (
    item.priceCents !== undefined ||
    item.name !== undefined ||
    item.categoryId !== undefined ||
    item.hidden !== undefined ||
    item.consultOnly !== undefined ||
    item.minUnits !== undefined ||
    item.serverId !== undefined ||
    item.discountPercent !== undefined ||
    item.remove === true
  );
}

/**
 * "Duplicar" do Editar preços (2026-11-30): cópias dos produtos marcados no
 * MESMO servidor ("Nome (cópia)") ou em `serverId` (mesmo nome, categoria
 * irmã do destino). Grava na hora, como o "Duplicar" de servidor da Central.
 */
export async function duplicateProductsAction(
  gameId: string,
  ids: string[],
  serverId: string | null,
): Promise<{ ok: true; created: number } | { ok: false; message: string }> {
  const role = await getSessionRole();
  if (!canAccess(role, "catalog")) {
    return { ok: false, message: "Sua conta não tem permissão para alterar produtos." };
  }
  if (
    !isValidId(gameId) ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > MAX_DUPLICATE_BATCH ||
    !ids.every(isValidId) ||
    new Set(ids).size !== ids.length ||
    (serverId !== null && !isValidId(serverId))
  ) {
    return { ok: false, message: "Lista de produtos inválida." };
  }
  const response = await apiPost<{ created: number }>("/admin/products/duplicate", {
    gameId,
    ids,
    ...(serverId ? { serverId } : {}),
  });
  if (!response.ok) {
    return {
      ok: false,
      message:
        (response.status === 400 || response.status === 404) && response.message
          ? response.message
          : "Não conseguimos duplicar agora. Tente novamente em instantes.",
    };
  }
  revalidatePath("/admin/produtos", "layout");
  revalidatePath("/admin/jogos", "layout");
  return { ok: true, created: response.data?.created ?? ids.length };
}

/**
 * O id vai para o CAMINHO da URL. Sem conferir o formato, um `../` vindo do
 * cliente viraria outra rota do backend no `fetch` (que normaliza o caminho) —
 * com a sessão de admin de quem chamou.
 */
function isValidId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id);
}

/** Teto do JSON da regra: 20 adicionais + 50 faixas cabem com folga em 20 KB. */
const MAX_PRICING_CHARS = 20_000;

/**
 * Lê o campo `pricing` do formulário: ausente/vazio = `undefined` (não mexer),
 * `"null"` = `null` (limpar), o resto é JSON validado pelo `pricingSchema` do
 * contrato — o MESMO que o backend usa. Vai adiante REMONTADO (o `data` do zod),
 * então chave extra injetada no JSON não viaja.
 */
function readPricing(
  form: FormData,
): { ok: true; value: Pricing | null | undefined } | { ok: false; message: string } {
  const raw = form.get("pricing");
  if (raw === null || raw === "") return { ok: true, value: undefined };
  if (typeof raw !== "string" || raw.length > MAX_PRICING_CHARS) {
    return { ok: false, message: "Regra de preço inválida." };
  }
  if (raw === "null") return { ok: true, value: null };

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, message: "Regra de preço inválida." };
  }
  const parsed = pricingSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Regra de preço inválida." };
  }
  return { ok: true, value: parsed.data };
}

/** Teto do JSON dos textos do pacote: 10 seções × 20 itens × 300 cabem em 80 KB. */
const MAX_CONTENT_CHARS = 300_000;

/**
 * Lê o campo `content` (textos da página do PACOTE, 2026-10-01): ausente/vazio
 * = `undefined` (não mexer); `"null"` ou nenhuma seção = `null` (limpar, a
 * página usa os textos da aba). O resto passa pelo MESMO schema dos textos da
 * aba (`tabContentSchema`) — texto puro, nos mesmos limites que o backend
 * confere de novo.
 */
function readContent(
  form: FormData,
): { ok: true; value: TabContent | null | undefined } | { ok: false; message: string } {
  const raw = form.get("content");
  if (raw === null || raw === "") return { ok: true, value: undefined };
  if (typeof raw !== "string" || raw.length > MAX_CONTENT_CHARS) {
    return { ok: false, message: "Textos do pacote inválidos." };
  }
  if (raw === "null") return { ok: true, value: null };

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, message: "Textos do pacote inválidos." };
  }
  const parsed = tabContentSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, message: `Textos do pacote: ${parsed.error.issues[0]?.message ?? "inválidos."}` };
  }
  return { ok: true, value: parsed.data.sections.length > 0 ? parsed.data : null };
}

/** Teto do JSON dos tópicos: 12 × 200 caracteres cabem com folga em 6 KB. */
const MAX_HIGHLIGHTS_CHARS = 6_000;

/**
 * Lê o campo `highlights` (JSON de `string[]`): ausente/vazio = `undefined`
 * (não mexer). O resto passa pelo `highlightsSchema` — trim, vazios fora, até
 * 12 × 200 — e vai adiante REMONTADO (a lista do zod).
 */
function readHighlights(
  form: FormData,
): { ok: true; value: string[] | undefined } | { ok: false; message: string } {
  const raw = form.get("highlights");
  if (raw === null || raw === "") return { ok: true, value: undefined };
  if (typeof raw !== "string" || raw.length > MAX_HIGHLIGHTS_CHARS) {
    return { ok: false, message: "Tópicos do card inválidos." };
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, message: "Tópicos do card inválidos." };
  }
  const parsed = highlightsSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Tópicos do card inválidos." };
  }
  return { ok: true, value: parsed.data };
}

/**
 * Banner da tela do serviço (2026-10-06): segundo arquivo, mesmas regras da
 * arte do card. Só vai quando o admin anexou um; sem arquivo, o backend mantém
 * o atual.
 */
function attachBanner(form: FormData, payload: FormData) {
  // "Remover banner" (2026-11-04): só na edição tem efeito; arquivo novo vence.
  if (form.get("removeBanner") === "1") payload.set("removeBanner", "true");
  const banner = form.get("banner");
  if (!(banner instanceof File) || banner.size === 0) return null;
  if (banner.size > MAX_IMAGE_BYTES) {
    return { ok: false as const, reason: "invalid" as const, message: "O banner precisa ter no máximo 5 MB." };
  }
  payload.set("banner", banner, banner.name);
  return null;
}

/**
 * "Consulte aqui" (2026-11-17). O formulário manda um `<input type="hidden">`
 * com "true" só quando a caixinha está marcada E a aba é de catálogo; qualquer
 * outro valor (ou ausência) é falso — fail secure: na dúvida, o produto segue
 * com preço e compra normais.
 */
function readConsultOnly(form: FormData): boolean {
  return form.get("consultOnly") === "true";
}

/**
 * Quebra do título no card (2026-11-17): o índice que o formulário mandou,
 * conferido contra o nome JÁ aparado (o mesmo `splitName` da vitrine). Fora
 * de um espaço do nome = sem quebra.
 */
function readNameBreak(form: FormData, name: string): number | null {
  const raw = form.get("nameBreak");
  if (typeof raw !== "string" || raw === "") return null;
  const at = Number(raw);
  return splitName(name, at) ? at : null;
}
