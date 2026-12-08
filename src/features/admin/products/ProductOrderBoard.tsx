"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Image from "next/image";
import { useMemo, useState, useTransition, type KeyboardEvent, type MouseEvent } from "react";
import { Field, fieldSurface } from "@/components/ui/Field";
import { SelectField } from "@/components/ui/SelectField";
import { ServerName, serverIcon } from "../ServerName";
import { SERVER_PLATFORM_LABEL, SERVER_PLATFORMS, isServerPlatform } from "@/features/game/serverPlatform";
import { cn } from "@/lib/cn";
import { ACTION_FAILED_MESSAGE, runAction } from "@/lib/safeAction";
import { saveProductOrderAction } from "./actions";
import { productImage } from "./catalog";
import type { OrderableProduct } from "./ordering";
import {
  ALL,
  applyVisibleOrder,
  categoryOrder,
  cutFilters,
  EMPTY_FILTERS,
  hasFilters,
  matchesFilters,
  moveSelection,
  moveSelectionTo,
  NONE,
  orderScope,
  rangeBetween,
  sameOrder,
  type OrderCategory,
  type OrderFilters,
} from "./orderBoard";

/**
 * Quantos produtos a vitrine mostra por fileira no desktop (grade 6 × 4 do
 * Figma). É o que define o que é "a primeira fileira" aqui.
 */
const ROW = 6;

/** Padrão estável: um `[]` novo a cada render refaria o mapa de produtos. */
const NO_SERVERS: { id: string; label: string; platform?: string | null }[] = [];

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });

/**
 * "Organizar ordem" (2026-09-24): a aba inteira de um jogo numa grade de 6
 * colunas — a MESMA largura de fileira da vitrine —, para arrastar.
 *
 * Tudo é rascunho até "SALVAR ORDEM". Além do arrasto (mouse, toque e
 * teclado, pelo `@dnd-kit`, como no Builder), cada card tem "topo", "fim" e ←/→:
 * levar um produto da posição 90 para a primeira fileira arrastando exigiria
 * rolar a tela com o card na mão.
 *
 * Desde 2026-11-09 (pedido do usuário):
 *  - FILTROS de busca, servidor, categoria e subcategoria. Com filtro, a ordem
 *    muda só ENTRE os produtos filtrados (`applyVisibleOrder`): os escondidos
 *    ficam onde estavam. O número do card é sempre a posição REAL na aba.
 *  - MULTISSELEÇÃO: caixa no card, Ctrl/⌘+clique e Shift+clique (intervalo).
 *    Arrastar um selecionado leva o grupo inteiro, na ordem em que estavam;
 *    "Topo"/"Fim" da barra fazem o mesmo sem arrastar.
 *
 * Desde 2026-11-18 (pedido do usuário): CATEGORIA/SUBCATEGORIA escolhida no
 * filtro organiza a ordem PRÓPRIA dela, que a vitrine usa quando o cliente
 * filtra por ela; a lista da aba (sem categoria) fica intacta. Cada lista tem
 * o seu rascunho, e o SALVAR grava todas as que mudaram.
 */
export function ProductOrderBoard({
  gameId,
  tabId,
  initial,
  initialCategoryOrders = {},
  servers = NO_SERVERS,
  categories = [],
}: {
  gameId: string;
  /** A aba do jogo (`tabId`). */
  tabId: string;
  initial: OrderableProduct[];
  /** Ordem gravada de cada categoria (id → ids). */
  initialCategoryOrders?: Record<string, string[]>;
  /** Servidores do jogo (filtro). */
  servers?: { id: string; label: string; platform?: string | null }[];
  /** Categorias que valem NESTA aba (globais + as da aba), lista plana com `parentId`. */
  categories?: OrderCategory[];
}) {
  const [saved, setSaved] = useState(() => initial.map((item) => item.id));
  const [order, setOrder] = useState(saved);
  // Ordem gravada de cada categoria, e os rascunhos das que a pessoa mexeu.
  const [categorySaved, setCategorySaved] = useState(initialCategoryOrders);
  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, string[]>>({});
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // LOCALIZAR (2026-12-07, pedido do usuário: "igual a pesquisa de texto de um
  // chat do WhatsApp"): a busca deixa de recortar, a lista fica inteira e a
  // página rola até cada produto achado (‹ anterior · próximo ›).
  const [locating, setLocating] = useState(false);
  const [hit, setHit] = useState(0);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Cada produto ganha a PLATAFORMA do servidor (2026-12-04, pedido do usuário):
  // item de mesmo nome em PC/PlayStation/Xbox só se separa por ela.
  const serverById = useMemo(() => new Map(servers.map((server) => [server.id, server])), [servers]);
  const byId = useMemo(
    () =>
      new Map(
        initial.map((item) => {
          const server = item.serverId ? serverById.get(item.serverId) : undefined;
          return [item.id, { ...item, platform: server?.platform ?? null } satisfies TileProduct];
        }),
      ),
    [initial, serverById],
  );
  // Localizando, a busca não recorta: só marca e rola.
  const filtered = hasFilters(locating ? { ...filters, search: "" } : filters);

  // Qual lista está aberta: a da aba (`null`) ou a de uma categoria.
  const scope = orderScope(filters);
  /** A ordem gravada de uma categoria, completada com os produtos dela. */
  const categoryBaseline = (categoryId: string) =>
    categoryOrder(saved, categoryId, categorySaved[categoryId], byId, categories);
  const list = scope
    ? (categoryDrafts[scope] ?? categoryOrder(order, scope, categorySaved[scope], byId, categories))
    : order;

  const changedCategories = Object.keys(categoryDrafts).filter(
    (categoryId) => !sameOrder(categoryDrafts[categoryId], categoryBaseline(categoryId)),
  );
  const tabDirty = !sameOrder(order, saved);
  const dirty = tabDirty || changedCategories.length > 0;

  // Busca e servidor recortam a lista aberta (a busca não, se localizando).
  const cut = cutFilters(locating ? { ...filters, search: "" } : filters);
  const visible = list.filter((id) => {
    const product = byId.get(id);
    return product ? matchesFilters(product, cut, categories) : false;
  });
  const position = new Map(list.map((id, index) => [id, index]));
  const categorySavedSet = scope ? new Set(categorySaved[scope] ?? []) : null;
  const selectedVisible = new Set(visible.filter((id) => selected.has(id)));
  /** Os produtos achados pelo Localizar, na ordem da tela. */
  const findHits = (search: string, among: readonly string[]) => {
    if (!search.trim()) return [];
    const only = { ...EMPTY_FILTERS, search };
    return among.filter((id) => {
      const product = byId.get(id);
      return product ? matchesFilters(product, only, categories) : false;
    });
  };
  const hits = locating ? findHits(filters.search, visible) : [];
  const hitSet = new Set(hits);
  const current = hits.length ? hits[Math.min(hit, hits.length - 1)] : null;

  /** Rola até o produto (o card fica no meio da tela, fora da barra fixa). */
  function scrollToProduct(id: string) {
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-order-id="${window.CSS.escape(id)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  /** Vai para o achado `index` (dá a volta nas pontas, como no WhatsApp). */
  function goToHit(index: number, list: readonly string[] = hits) {
    if (list.length === 0) return;
    const next = ((index % list.length) + list.length) % list.length;
    setHit(next);
    scrollToProduct(list[next]);
  }

  function changeSearch(search: string) {
    if (!locating) {
      changeFilters({ search });
      return;
    }
    // Localizando: nada é recortado, então a seleção continua valendo.
    setFilters((current) => ({ ...current, search }));
    goToHit(0, findHits(search, visible));
  }

  /** Localizando: Enter = próximo achado; Shift+Enter = anterior; Esc fecha. */
  function locateKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (!locating) return;
    if (event.key === "Enter") {
      event.preventDefault();
      goToHit(hit + (event.shiftKey ? -1 : 1));
    } else if (event.key === "Escape") {
      event.preventDefault();
      toggleLocate();
    }
  }

  function toggleLocate() {
    const next = !locating;
    setLocating(next);
    setSelected(new Set());
    setAnchor(null);
    if (next) {
      // O campo da barra fixa recebe o foco: dá para seguir digitando e
      // apertando Enter sem voltar lá em cima.
      requestAnimationFrame(() => document.getElementById("ordem-localizar")?.focus());
      // A lista volta a ficar inteira: os achados são procurados nela.
      const all = list.filter((id) => {
        const product = byId.get(id);
        return product ? matchesFilters(product, { ...cut, search: "" }, categories) : false;
      });
      goToHit(0, findHits(filters.search, all));
    } else {
      setHit(0);
    }
  }

  const roots = categories.filter((category) => !category.parentId);
  const children = categories.filter((category) => category.parentId && category.parentId === filters.category);
  const hasNoServer = initial.some((item) => !item.serverId);
  // Plataformas que aparecem nesta aba (o filtro só vale com 2+).
  const platforms = SERVER_PLATFORMS.filter((platform) =>
    initial.some((item) => item.serverId && serverById.get(item.serverId)?.platform === platform),
  );
  // Servidores da plataforma escolhida; rótulo repetido ganha a plataforma.
  const serverOptions = servers.filter((server) => filters.platform === ALL || server.platform === filters.platform);
  const repeatedLabels = new Set(
    servers
      .map((server) => server.label.trim().toLowerCase())
      .filter((label, index, all) => all.indexOf(label) !== index),
  );
  const serverOptionLabel = (server: { label: string; platform?: string | null }) =>
    repeatedLabels.has(server.label.trim().toLowerCase()) && isServerPlatform(server.platform)
      ? `${server.label} (${SERVER_PLATFORM_LABEL[server.platform]})`
      : server.label;
  const hasNoCategory = initial.some((item) => !item.categoryId && !(item.extraCategoryIds ?? []).length);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  /** Nova ordem dos VISÍVEIS, encaixada nas posições que eles ocupavam. */
  function reorderVisible(next: string[]) {
    if (scope) {
      // A lista da categoria muda; a da aba não.
      setCategoryDrafts((current) => ({ ...current, [scope]: applyVisibleOrder(list, visible, next) }));
    } else {
      setOrder((current) => applyVisibleOrder(current, visible, next));
    }
    setMessage(null);
  }

  /**
   * TOPO/FIM DE VERDADE (2026-12-07, pedido do usuário: "pesquisar o item que eu
   * quero, mesmo com vários do mesmo nome em servidores diferentes, e mover pro
   * topo ou pro fim"). Com busca/servidor/plataforma, "topo" e "fim" levam ao
   * começo/fim da LISTA INTEIRA aberta (aba ou categoria), não só ao primeiro
   * lugar entre os filtrados. O arrasto continua entre os filtrados.
   */
  function moveToEdge(ids: ReadonlySet<string>, where: "top" | "bottom") {
    if (ids.size === 0) return;
    const next = moveSelectionTo(list, ids, where);
    if (sameOrder(next, list)) return;
    if (scope) setCategoryDrafts((current) => ({ ...current, [scope]: next }));
    else setOrder(next);
    setMessage(null);
  }

  /**
   * ← / → do card (2026-12-07, pedido do usuário: "quando eu pesquisava um item
   * ele não liberava os botões dele"): andam UMA posição na lista INTEIRA. Com a
   * busca achando um só, ele era o 1º e o último dos achados e os botões ficavam
   * travados. O arrasto continua entre os filtrados.
   */
  function step(id: string, delta: -1 | 1) {
    const from = list.indexOf(id);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= list.length) return;
    const next = arrayMove(list, from, to);
    if (scope) setCategoryDrafts((current) => ({ ...current, [scope]: next }));
    else setOrder(next);
    setMessage(null);
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= visible.length || from === to) return;
    reorderVisible(arrayMove(visible, from, to));
  }

  function changeFilters(next: Partial<OrderFilters>) {
    setFilters((current) => ({ ...current, ...next }));
    // Seleção feita com outro filtro poderia mover produtos que a pessoa não vê.
    setSelected(new Set());
    setAnchor(null);
  }

  function toggle(id: string, event?: { shiftKey?: boolean }) {
    if (event?.shiftKey && anchor) {
      const range = rangeBetween(visible, anchor, id);
      setSelected((current) => new Set([...current, ...range]));
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAnchor(id);
  }

  function handleDragStart(event: DragStartEvent) {
    const id = String(event.active.id);
    setActiveId(id);
    // Arrastar um card FORA da seleção é arrasto de um só: a seleção some
    // para ninguém achar que o grupo vai junto.
    if (!selected.has(id) && selected.size > 0) setSelected(new Set());
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeKey = String(active.id);
    const overKey = String(over.id);
    if (selectedVisible.has(activeKey) && selectedVisible.size > 1) {
      reorderVisible(moveSelection(visible, selectedVisible, activeKey, overKey));
      return;
    }
    move(visible.indexOf(activeKey), visible.indexOf(overKey));
  }

  function save() {
    // Fotografia do que vai ser gravado: a pessoa pode seguir mexendo.
    const tabOrder = tabDirty ? order : null;
    const categoryLists = changedCategories.map((categoryId) => [categoryId, categoryDrafts[categoryId]] as const);
    startTransition(async () => {
      const failed = { ok: false as const, message: ACTION_FAILED_MESSAGE };
      if (tabOrder) {
        const result = await runAction(() => saveProductOrderAction(gameId, tabId, tabOrder), failed);
        if (!result.ok) {
          setMessage({ tone: "error", text: result.message });
          return;
        }
        setSaved(tabOrder);
      }
      // Uma gravação por categoria mexida (normalmente uma ou duas).
      for (const [categoryId, ids] of categoryLists) {
        const result = await runAction(() => saveProductOrderAction(gameId, tabId, ids, categoryId), failed);
        if (!result.ok) {
          setMessage({ tone: "error", text: result.message });
          return;
        }
        setCategorySaved((current) => ({ ...current, [categoryId]: ids }));
        setCategoryDrafts((current) => {
          const next = { ...current };
          if (next[categoryId] === ids) delete next[categoryId];
          return next;
        });
      }
      setMessage({ tone: "ok", text: "Ordem salva. A vitrine já mostra a nova ordem." });
    });
  }

  function discard() {
    setOrder(saved);
    setCategoryDrafts({});
    setMessage(null);
  }

  const dragging = activeId !== null && selectedVisible.has(activeId) && selectedVisible.size > 1;

  return (
    <div>
      {/* Barra fixa: salvar precisa estar à mão depois de rolar 120 produtos. */}
      <div className="sticky top-[12px] z-20 flex flex-col gap-[12px] rounded-[20px] border border-brand-border bg-brand-surface/95 px-[20px] py-[14px] backdrop-blur-[10px]">
        <div className="flex flex-wrap items-center gap-[16px]">
          <p className="font-helvetica text-[14px] text-brand-fg-muted">
            <strong className="font-bold text-white">
              {visible.length !== order.length
                ? `${visible.length} de ${order.length} produtos.`
                : `${order.length} produtos.`}
            </strong>{" "}
            Arraste para mudar a ordem. Os {ROW} primeiros formam a{" "}
            <strong className="text-white">1ª fileira</strong> da vitrine.
          </p>

          <div className="ml-auto flex items-center gap-[10px]">
            {message ? (
              <span
                role="status"
                className={cn("font-helvetica text-[13px]", message.tone === "ok" ? "text-brand-rating" : "text-red-9")}
              >
                {message.text}
              </span>
            ) : dirty ? (
              <span className="font-helvetica text-[13px] text-brand-orange">Alterações não salvas</span>
            ) : null}

            <button
              type="button"
              disabled={!dirty || pending}
              onClick={discard}
              className="h-[40px] rounded-full border border-white/15 px-[18px] font-poppins text-[13px] font-bold text-white/80 transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              DESCARTAR
            </button>
            <button
              type="button"
              disabled={!dirty || pending}
              onClick={save}
              className="h-[40px] rounded-full bg-[image:var(--brand-orange-gradient)] px-[22px] font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pending ? "SALVANDO..." : "SALVAR ORDEM"}
            </button>
          </div>
        </div>

        {/* Localizar (2026-12-07): fica na barra FIXA para seguir à mão enquanto
            a página rola até cada achado, como a busca de um chat do WhatsApp. */}
        {locating ? (
          <div className="flex flex-wrap items-center gap-[10px] border-t border-white/10 pt-[12px]">
            <input
              id="ordem-localizar"
              type="search"
              aria-label="Localizar produto na lista"
              value={filters.search}
              onChange={(event) => changeSearch(event.target.value)}
              onKeyDown={locateKeys}
              placeholder="Localizar: nome, servidor ou plataforma"
              maxLength={80}
              className={cn(fieldSurface(), "h-[40px] w-[320px] max-w-full rounded-full text-[14px]")}
            />
            <span role="status" className="min-w-[90px] font-helvetica text-[13px] text-brand-fg-muted">
              {!filters.search.trim()
                ? "Digite para localizar"
                : hits.length
                  ? `${Math.min(hit, hits.length - 1) + 1} de ${hits.length}`
                  : "Nenhum achado"}
            </span>
            <BarButton onClick={() => goToHit(hit - 1)} disabled={hits.length === 0}>
              ‹ Anterior
            </BarButton>
            <BarButton onClick={() => goToHit(hit + 1)} disabled={hits.length === 0}>
              Próximo ›
            </BarButton>
            <BarButton onClick={toggleLocate}>Fechar</BarButton>
            <span className="font-helvetica text-[12px] text-brand-fg-subtle">
              Enter = próximo. Use “topo” ou “fim” no card destacado.
            </span>
          </div>
        ) : null}

        {/* Seleção (aparece com 1+ marcado): o que dá para fazer com o grupo. */}
        {selectedVisible.size > 0 ? (
          <div className="flex flex-wrap items-center gap-[10px] border-t border-white/10 pt-[12px]">
            <span className="font-poppins text-[13px] font-bold text-white">
              {selectedVisible.size} {selectedVisible.size === 1 ? "selecionado" : "selecionados"}
            </span>
            <BarButton onClick={() => moveToEdge(selectedVisible, "top")}>
              Mover para o topo
            </BarButton>
            <BarButton onClick={() => moveToEdge(selectedVisible, "bottom")}>
              Mover para o fim
            </BarButton>
            <BarButton onClick={() => setSelected(new Set())}>Limpar seleção</BarButton>
            <span className="font-helvetica text-[12px] text-brand-fg-subtle">
              Arraste qualquer um dos selecionados para levar o grupo todo.
            </span>
          </div>
        ) : null}
      </div>

      {/* Filtros (2026-11-09). */}
      <div
        className={cn(
          "mt-[18px] grid grid-cols-1 items-end gap-[12px] sm:grid-cols-2",
          platforms.length > 1 ? "xl:grid-cols-[1.4fr_0.9fr_1fr_1fr_1fr_auto]" : "xl:grid-cols-[1.4fr_1fr_1fr_1fr_auto]",
        )}
      >
        <Field label="Buscar" htmlFor="ordem-busca" errorId="ordem-busca-erro">
          <div className="flex items-center gap-[8px]">
            <input
              id="ordem-busca"
              type="search"
              value={filters.search}
              onChange={(event) => changeSearch(event.target.value)}
              onKeyDown={locateKeys}
              placeholder={locating ? "Localizar na lista…" : "Nome, servidor ou plataforma"}
              maxLength={80}
              className={cn(fieldSurface(), "h-[50px] min-w-0 flex-1 rounded-full")}
            />
            <button
              type="button"
              onClick={toggleLocate}
              aria-pressed={locating}
              title="Localizar: em vez de esconder os outros, rola a página até cada produto achado"
              className={cn(
                "h-[50px] shrink-0 rounded-full border px-[16px] font-poppins text-[12px] font-bold transition-colors",
                locating
                  ? "border-brand-orange bg-brand-orange/15 text-white"
                  : "border-white/15 text-white/85 hover:border-brand-orange/60 hover:bg-white/5",
              )}
            >
              Localizar
            </button>
          </div>
        </Field>
        {platforms.length > 1 ? (
          <SelectField
            label="Plataforma"
            value={filters.platform}
            onValueChange={(platform: string) =>
              changeFilters({
                platform,
                // Servidor de outra plataforma não sobra escolhido (a lista viraria vazia).
                // "Sem servidor" também sai: produto sem servidor não tem plataforma.
                ...(filters.server !== ALL &&
                platform !== ALL &&
                serverById.get(filters.server)?.platform !== platform
                  ? { server: ALL }
                  : {}),
              })
            }
            options={[
              { value: ALL, label: "Todas as plataformas" },
              ...platforms.map((platform) => ({
                value: platform,
                label: SERVER_PLATFORM_LABEL[platform],
                icon: serverIcon(platform),
              })),
            ]}
          />
        ) : null}
        <SelectField
          label="Servidor"
          value={filters.server}
          onValueChange={(server: string) => changeFilters({ server })}
          options={[
            { value: ALL, label: filters.platform === ALL ? "Todos os servidores" : "Todos desta plataforma" },
            ...serverOptions.map((server) => ({
              value: server.id,
              label: serverOptionLabel(server),
              icon: serverIcon(server.platform),
            })),
            ...(hasNoServer && filters.platform === ALL ? [{ value: NONE, label: "Sem servidor" }] : []),
          ]}
        />
        <SelectField
          label="Categoria"
          value={filters.category}
          onValueChange={(category: string) => changeFilters({ category, subcategory: ALL })}
          options={[
            { value: ALL, label: "Todas as categorias" },
            ...roots.map((category) => ({ value: category.id, label: category.label })),
            ...(hasNoCategory ? [{ value: NONE, label: "Sem categoria" }] : []),
          ]}
        />
        <SelectField
          label="Subcategoria"
          value={filters.subcategory}
          disabled={children.length === 0}
          onValueChange={(subcategory: string) => changeFilters({ subcategory })}
          options={[
            { value: ALL, label: children.length ? "Todas as subcategorias" : "Escolha uma categoria" },
            ...children.map((category) => ({ value: category.id, label: category.label })),
          ]}
        />
        <div className="flex flex-wrap gap-[8px]">
          <BarButton onClick={() => setSelected(new Set(visible))} disabled={visible.length === 0}>
            Selecionar {filtered ? "filtrados" : "todos"}
          </BarButton>
          {filtered || filters.search ? (
            <BarButton onClick={() => changeFilters(EMPTY_FILTERS)}>Limpar filtros</BarButton>
          ) : null}
        </div>
      </div>
      <p className="mt-[10px] pl-[4px] font-helvetica text-[12px] text-brand-fg-subtle">
        {scope ? (
          <>
            Organizando a ordem de <strong className="text-white">{categoryLabel(categories, scope)}</strong>: é a que
            o cliente vê ao filtrar por ela. A ordem da aba (sem categoria) não muda.
          </>
        ) : (
          <>
            Organizando a ordem da <strong className="text-white">aba inteira</strong>. Escolha uma categoria ou
            subcategoria para organizar a ordem própria dela.
          </>
        )}
        {locating
          ? " Localizar não esconde nada: rola até cada produto achado (Enter = próximo). Use “topo” e “fim” no card achado."
          : ""}
        {filtered && ((!locating && filters.search.trim()) || filters.server !== ALL || filters.platform !== ALL)
          ? " Busca, plataforma e servidor só recortam: os botões do card (topo, ←, →, fim) andam na lista inteira; arrastar muda a ordem só entre os filtrados."
          : ""}
      </p>

      {visible.length === 0 ? (
        <p className="mt-[24px] rounded-2xl border border-white/10 px-4 py-6 text-center font-helvetica text-[14px] text-brand-fg-muted">
          Nenhum produto com esses filtros.
        </p>
      ) : (
        <DndContext
          id="product-order"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragCancel={() => setActiveId(null)}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={visible} strategy={rectSortingStrategy}>
            <ol className="mt-[24px] grid grid-cols-2 gap-[14px] md:grid-cols-4 xl:grid-cols-6">
              {visible.map((id, index) => {
                const product = byId.get(id);
                if (!product) return null;
                return (
                  <SortableTile
                    key={id}
                    product={product}
                    position={position.get(id) ?? index}
                    // Na lista de uma categoria, "organizado" é ter posição
                    // gravada NELA; o resto segue a ordem da aba.
                    ordered={categorySavedSet ? categorySavedSet.has(id) : product.ordered}
                    unorderedLabel={categorySavedSet ? "Aba" : "A–Z"}
                    // Topo/fim olham a lista INTEIRA (2026-12-07): com busca, o
                    // 1º encontrado pode não ser o 1º da aba.
                    atTop={position.get(id) === 0}
                    atBottom={position.get(id) === list.length - 1}
                    selected={selected.has(id)}
                    found={hitSet.has(id) ? (id === current ? "current" : "other") : null}
                    groupCount={id === activeId && dragging ? selectedVisible.size : 0}
                    faded={dragging && id !== activeId && selected.has(id)}
                    onToggle={(event) => toggle(id, event)}
                    onStep={(delta) => step(id, delta)}
                    onEdge={(where) => {
                      moveToEdge(new Set([id]), where);
                      // Localizando: a tela acompanha o card até o topo/fim e o
                      // contador continua nele (vira o 1º ou o último achado).
                      if (hitSet.has(id)) {
                        setHit(where === "top" ? 0 : hits.length - 1);
                        scrollToProduct(id);
                      }
                    }}
                  />
                );
              })}
            </ol>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

function BarButton({
  children,
  onClick,
  disabled = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-[36px] rounded-full border border-white/15 px-[14px] font-poppins text-[12px] font-bold text-white/85 transition-colors hover:border-brand-orange/60 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** Nome da categoria aberta ("Armas › Chaves" para subcategoria). */
function categoryLabel(categories: readonly OrderCategory[], id: string): string {
  const category = categories.find((item) => item.id === id);
  if (!category) return "esta categoria";
  const parent = category.parentId ? categories.find((item) => item.id === category.parentId) : undefined;
  return parent ? `${parent.label} › ${category.label}` : category.label;
}

/** O produto do quadro com a plataforma do servidor já resolvida. */
type TileProduct = OrderableProduct & { platform: string | null };

function SortableTile({
  product,
  position,
  ordered,
  unorderedLabel,
  atTop,
  atBottom,
  selected,
  found,
  groupCount,
  faded,
  onToggle,
  onStep,
  onEdge,
}: {
  product: TileProduct;
  /** Posição REAL na lista aberta (aba ou categoria, 0-based), com ou sem recorte. */
  position: number;
  /** Já tem posição gravada na lista aberta. */
  ordered: boolean;
  /** Etiqueta de quem ainda não foi organizado ("A–Z" na aba, "Aba" na categoria). */
  unorderedLabel: string;
  /** Já é o 1º / o último da lista INTEIRA (botões topo, ←, → e fim). */
  atTop: boolean;
  atBottom: boolean;
  selected: boolean;
  /** Achado pelo Localizar: o atual ganha destaque forte; os outros, leve. */
  found: "current" | "other" | null;
  /** Arrastando um grupo: quantos vão junto (mostrado no card que se move). */
  groupCount: number;
  /** Os outros selecionados enquanto o grupo é arrastado. */
  faded: boolean;
  onToggle: (event: { shiftKey?: boolean }) => void;
  /** Uma posição antes (−1) ou depois (+1) na lista inteira. */
  onStep: (delta: -1 | 1) => void;
  /** Leva ao começo/fim da lista inteira, mesmo com filtro. */
  onEdge: (where: "top" | "bottom") => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: product.id,
  });
  const image = productImage(product.imageUrl ?? null);
  const firstRow = position < ROW;

  // Ctrl/⌘+clique e Shift+clique no card também selecionam (o arrasto só
  // começa com 6px de movimento, então o clique chega aqui).
  function handleClick(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      event.preventDefault();
      onToggle({ shiftKey: event.shiftKey });
    }
  }

  return (
    <li
      ref={setNodeRef}
      data-order-id={product.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex flex-col rounded-[18px] border bg-brand-surface p-[10px] transition-opacity",
        selected ? "border-brand-orange ring-2 ring-brand-orange/50" : firstRow ? "border-brand-orange/60" : "border-white/10",
        found === "current" && "ring-4 ring-brand-rating shadow-[0_0_28px_rgba(255,200,0,0.35)]",
        found === "other" && "ring-2 ring-brand-rating/45",
        isDragging && "z-10 shadow-[0_16px_40px_rgba(0,0,0,.6)]",
        faded && "opacity-40",
      )}
    >
      {groupCount > 1 ? (
        <span className="absolute -top-[10px] -right-[10px] z-20 rounded-full bg-brand-orange px-[10px] py-[3px] font-poppins text-[12px] font-bold text-black shadow">
          {groupCount} produtos
        </span>
      ) : null}

      {/* A ALÇA é o card inteiro menos os botões: arrastar de qualquer ponto,
          e os botões continuam clicáveis (o sensor exige 6px de movimento). */}
      <div
        {...attributes}
        {...listeners}
        onClick={handleClick}
        aria-label={`${product.name}, posição ${position + 1}. Espaço para pegar, setas para mover.`}
        className="flex cursor-grab touch-none flex-col gap-[8px] outline-none select-none active:cursor-grabbing focus-visible:rounded-[12px] focus-visible:ring-2 focus-visible:ring-brand-orange"
      >
        <div className="flex items-center justify-between gap-[6px]">
          <span
            className={cn(
              "rounded-full px-[8px] py-[2px] font-poppins text-[12px] font-bold",
              firstRow ? "bg-brand-orange text-black" : "bg-white/10 text-white/80",
            )}
          >
            #{position + 1}
          </span>
          {firstRow ? (
            <span className="font-poppins text-[10px] font-bold tracking-[0.1px] text-brand-orange">1ª FILEIRA</span>
          ) : !ordered ? (
            <span
              className="font-helvetica text-[10px] text-brand-fg-subtle"
              title={
                unorderedLabel === "A–Z"
                  ? "Ainda não organizado: está em ordem alfabética"
                  : "Ainda não organizado nesta categoria: segue a ordem da aba"
              }
            >
              {unorderedLabel}
            </span>
          ) : null}
        </div>

        <div className="relative aspect-[263/200] overflow-hidden rounded-[12px] bg-white/5">
          {image ? (
            <Image unoptimized
              src={image.src}
              alt=""
              fill
              sizes="200px"
              className="pointer-events-none object-cover"
              draggable={false}
            />
          ) : null}
        </div>

        <p className="line-clamp-2 min-h-[36px] font-poppins text-[13px] leading-[18px] font-semibold text-white">
          {product.name}
        </p>
        <p className="font-helvetica text-[12px] text-brand-fg-muted">{brl.format(product.priceCents / 100)}</p>
        {/* Servidor COM o ícone da plataforma (2026-12-04): itens de mesmo nome
            em servidores/plataformas diferentes se distinguem no card. */}
        {product.serverLabel ? (
          <ServerName
            label={product.serverLabel}
            platform={product.platform}
            className="-mt-[4px] font-helvetica text-[12px] font-bold text-white/85"
            iconClassName="size-[13px]"
          />
        ) : null}
      </div>

      {/* Caixa de seleção FORA da alça: clicar nela nunca começa arrasto. */}
      <label className="absolute top-[44px] left-[16px] z-10 flex size-[26px] cursor-pointer items-center justify-center rounded-[8px] border border-white/30 bg-black/70 backdrop-blur-sm">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => undefined}
          onClick={(event) => onToggle({ shiftKey: event.shiftKey })}
          aria-label={`Selecionar ${product.name}`}
          className="size-[16px] cursor-pointer accent-[var(--brand-orange,#ff7300)]"
        />
      </label>

      <div className="mt-[8px] flex gap-[6px]">
        <TileButton onClick={() => onEdge("top")} disabled={atTop} label="Levar para o topo">
          topo
        </TileButton>
        <TileButton onClick={() => onStep(-1)} disabled={atTop} label="Uma posição antes">
          ←
        </TileButton>
        <TileButton onClick={() => onStep(1)} disabled={atBottom} label="Uma posição depois">
          →
        </TileButton>
        {/* "fim" (2026-11-09, pedido do usuário): o par do "topo". Desde
            2026-12-07, com filtro, vai para o fim da lista inteira. */}
        <TileButton onClick={() => onEdge("bottom")} disabled={atBottom} label="Levar para o fim">
          fim
        </TileButton>
      </div>
    </li>
  );
}

function TileButton({
  children,
  onClick,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="h-[28px] flex-1 rounded-full border border-white/10 font-poppins text-[12px] text-white/80 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}
