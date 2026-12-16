"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toastError, toastOk } from "@/components/ui/Toasts";
import { cn } from "@/lib/cn";
import { ACTION_FAILED_MESSAGE, ACTION_FAILED_UPLOAD_MESSAGE, runAction } from "@/lib/safeAction";
import {
  addSectionItemAction,
  deleteSectionItemAction,
  publishPageAction,
  removeVideoAction,
  reorderSectionItemsAction,
  saveItemFieldsAction,
  saveVideoLinkAction,
  setSectionItemGameAction,
  uploadItemImageAction,
  uploadSectionImageAction,
  videoUploadedAction,
} from "../actions";
import { sectionKey, sitePage, type GameOption } from "@/features/site/sections";
import { imageHintFor } from "./imageHint";
import { ItemToolbar, type ItemSelection } from "./ItemToolbar";
import { uploadSectionVideo, VIDEO_ACCEPT } from "./videoUpload";
import { VideoToolbar, type VideoSelection } from "./VideoToolbar";
import { SectionOrderList } from "./SectionOrderList";
import { useScaledPreview } from "./useScaledPreview";
import type { RichAlign } from "../richText";
import { finalValue } from "./richDom";
import { RichToolbar } from "./RichToolbar";
import { cssZoom } from "@/lib/siteZoom";

/**
 * Edição da página no PRÓPRIO desenho dela (2026-09-15) — substitui o
 * formulário de "Edição de sessões".
 *
 * ── Como funciona ──────────────────────────────────────────────────────────
 * O SERVIDOR entrega a página montada, bloco a bloco, como a loja a desenha.
 * Aqui ela é reduzida por `transform: scale` e ganha um modo de edição: clicar
 * num texto edita ali mesmo, clicar numa arte abre o seletor de arquivo, e a
 * lista lateral arrasta as sessões.
 *
 * ── Por que atributo no HTML, e não um componente `<Editable>` ────────────
 * Cada pedaço editável carrega `data-edit-field` (texto da sessão),
 * `data-edit-image` (arte da sessão) ou `data-edit-item` (campo de um item de
 * lista). O editor acha pelo atributo. Envolver cada texto num componente que
 * sabe editar levaria o código de edição para as páginas PÚBLICAS, que são a
 * maior parte do tráfego e não têm nada a ver com isso.
 *
 * ── Rascunho e publicação ──────────────────────────────────────────────────
 * Texto e ordem ficam em RASCUNHO até "PUBLICAR" (escolha do usuário). A ARTE é
 * exceção e sobe na hora: binário não cabe num rascunho de memória — a mesma
 * regra do Builder de Páginas.
 */

export type EditorBlock = {
  key: string;
  label: string;
  gap: number;
  node: ReactNode;
  /**
   * Como a seção chama UM item da lista ("review", "membro"). Ausente = a seção
   * não tem lista, e o item não ganha barrinha de ações.
   */
  itemLabel?: string;
  /**
   * Listas EXTRAS que este bloco desenha, por chave cheia. O hero tem duas: os
   * cards do carrossel (`home:hero`) e as artes do banner
   * (`home:hero-banner`), que não é uma sessão do catálogo.
   */
  itemLabels?: Record<string, string>;
};

/** Largura real do desenho da loja — a mesma de `app/page.tsx`. */
const PAGE_WIDTH = 1820;

/** Artes do banner da home: a única lista daqui com link próprio por item. */
const HERO_BANNER_LIST = "home:hero-banner";

/** Chave de rascunho de item: `item|<sessao>|<id>|<campo>`. */
const ITEM_PREFIX = "item|";

type Draft = Record<string, string>;
type PendingImage =
  /** `slot` "secondary" = a segunda arte da sessão (foto do CEO no vídeo). */
  | { kind: "section"; key: string; slot?: "secondary" }
  | { kind: "item"; sectionKey: string; id: string; field: string }
  /**
   * Item que ainda NÃO existe: nasce no banco só quando o arquivo chega.
   *
   * Criar antes e preencher depois deixava lixo — quem abre o seletor e
   * desiste (fechar a janela do sistema não avisa a página) ficava com um item
   * sem arte, invisível na loja e somando um a cada clique.
   */
  | { kind: "new-item"; sectionKey: string; itemLabel: string; field: string };

export function PageEditor({
  page,
  blocks,
  initialOrder,
  initialHidden,
  games = [],
  orderLocked = false,
}: {
  page: string;
  blocks: EditorBlock[];
  initialOrder: string[];
  initialHidden: string[];
  /** Jogos cadastrados, para o botão "jogo" dos slides do hero. */
  games?: GameOption[];
  /**
   * A ORDEM das seções pertence ao construtor de páginas (2026-09-25). Com
   * isto ligado, esta tela só edita textos e imagens — duas telas mandando na
   * ordem discordariam na primeira mudança.
   */
  orderLocked?: boolean;
}) {
  const router = useRouter();
  const gameSectionKeys = new Set(
    (sitePage(page)?.sections ?? [])
      .filter((section) => section.list?.game)
      .map((section) => sectionKey(page, section.key)),
  );
  const [order, setOrder] = useState(initialOrder);
  const [hidden, setHidden] = useState(initialHidden);
  const [draft, setDraft] = useState<Draft>({});
  // Campo FORMATADO em edição — mostra a barra de formatação sobre ele.
  const [richEditing, setRichEditing] = useState<RichEditing | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  /**
   * A escolha de recolher a lista fica GRAVADA no navegador de quem edita.
   * Começa aberta no servidor e no primeiro quadro (senão o HTML do servidor e
   * o do cliente discordariam), e o efeito aplica a preferência logo depois.
   */
  useEffect(() => {
    try {
      if (localStorage.getItem("l4t-editor-sidebar") === "fechada") setSidebarOpen(false);
    } catch {
      // Navegador com armazenamento bloqueado: segue com a lista aberta.
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((open) => {
      try {
        localStorage.setItem("l4t-editor-sidebar", open ? "fechada" : "aberta");
      } catch {
        // Idem: a preferência não persiste, a tela funciona igual.
      }
      return !open;
    });
  }, []);
  /** `fit` cabe na largura; `100` mostra a página no tamanho real, com rolagem. */
  const [zoom, setZoom] = useState<"fit" | "100">("fit");
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingImage = useRef<PendingImage | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<ItemSelection | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [itemBusy, setItemBusy] = useState(false);
  const [video, setVideo] = useState<VideoSelection | null>(null);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);
  const { outerRef, innerRef, scale, height } = useScaledPreview(
    PAGE_WIDTH,
    zoom === "100" ? 1 : undefined,
  );

  // O servidor mandou uma página nova (depois de publicar): o rascunho morre.
  useEffect(() => {
    setOrder(initialOrder);
    setHidden(initialHidden);
    setDraft({});
  }, [initialOrder, initialHidden, blocks]);

  const dirty =
    Object.keys(draft).length > 0 || orderChanged(order, hidden, initialOrder, initialHidden);

  // Sair com rascunho pendente avisa — foi a pendência que ficou no Builder.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /**
   * `mousedown`, e NÃO `click` — conserto de um defeito real: no `click` o
   * navegador já processou o foco do gesto, e o `blur` encerrava a edição no
   * mesmo instante em que ela começava.
   */
  const onStageMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const commit = (key: string, value: string) =>
      setDraft((current) => ({ ...current, [key]: value }));

    // TEXTO antes de IMAGEM: o texto do hero fica DENTRO da área da arte, e
    // perguntar pela imagem primeiro abria o seletor de arquivo no lugar da
    // edição.
    const field = target.closest<HTMLElement>("[data-edit-field]");
    if (field) {
      if (field.isContentEditable) return;
      event.preventDefault();
      startEditing(
        field,
        field.dataset.editField ?? "",
        commit,
        { x: event.clientX, y: event.clientY },
        setRichEditing,
      );
      return;
    }

    const item = target.closest<HTMLElement>("[data-edit-item]");
    if (item) {
      const [sectionKey, id, itemField] = (item.dataset.editItem ?? "").split("|");
      if (!sectionKey || !id || !itemField) return;

      // Selecionar ANTES de qualquer coisa, inclusive quando o clique é numa
      // arte: em card que é quase só imagem (guia, foto da equipe, card do
      // hero) não havia onde clicar para pegar a barrinha de ações.
      const isImage = itemField === "image" || itemField === "secondaryImage";
      selectItem(sectionKey, id, item, isImage ? (itemField as "image" | "secondaryImage") : undefined);

      if (isImage) {
        // NÃO abre o seletor de arquivo aqui: quem clica numa arte quase sempre
        // quer mexer no card (mover, remover). Trocar a imagem é o botão
        // "trocar imagem" da barrinha.
        event.preventDefault();
        return;
      }
      if (item.isContentEditable) return;
      event.preventDefault();
      startEditing(
        item,
        `${ITEM_PREFIX}${sectionKey}|${id}|${itemField}`,
        commit,
        { x: event.clientX, y: event.clientY },
        setRichEditing,
      );
      return;
    }

    // Lista ainda VAZIA: o clique cria o primeiro item e já pede a arte.
    const adder = target.closest<HTMLElement>("[data-edit-add]");
    if (adder) {
      const [sectionKey, itemLabel] = (adder.dataset.editAdd ?? "").split("|");
      if (sectionKey && itemLabel) {
        event.preventDefault();
        void addToList(sectionKey, itemLabel, "image");
        return;
      }
    }

    // Clicou fora de qualquer item: a barrinha de ações some.
    setSelection(null);
    setConfirmingRemove(false);

    // VÍDEO: abre o painel (capa, arquivo ou link) em vez do seletor de
    // arquivo — um clique não diria qual das três coisas trocar.
    const videoBlock = target.closest<HTMLElement>("[data-edit-video]");
    if (videoBlock) {
      event.preventDefault();
      // A caixa do `data-edit-video` não tem tamanho (o player dentro dela é
      // absoluto) e fica no canto da SEÇÃO — o painel abria em cima do título,
      // longe do vídeo, e passava despercebido (2026-09-24). A posição vem da
      // moldura do player, que é o primeiro filho.
      const frame = videoBlock.firstElementChild ?? videoBlock;
      const rect = frame.getBoundingClientRect();
      const zoom = cssZoom();
      const current = videoBlock.dataset.videoCurrent;
      setVideo({
        key: videoBlock.dataset.editVideo ?? "",
        rect: { top: rect.top / zoom, left: rect.left / zoom, width: rect.width / zoom },
        current: current === "file" || current === "link" ? current : "none",
        link: videoBlock.dataset.videoLink ?? "",
      });
      return;
    }
    setVideo(null);

    const image = target.closest<HTMLElement>("[data-edit-image]");
    if (!image) return;
    event.preventDefault();
    pendingImage.current = {
      kind: "section",
      key: image.dataset.editImage ?? "",
      slot: image.dataset.editSlot === "secondary" ? "secondary" : undefined,
    };
    fileRef.current?.click();
  }, []);

  /**
   * Os ids da lista, NA ORDEM EM QUE A PÁGINA OS DESENHA.
   *
   * Lidos do DOM em vez de recebidos do servidor: o que está na tela é a
   * verdade do que o admin vê, inclusive depois de um item novo entrar. É
   * também o que permite mover sem carregar a lista inteira de novo.
   */
  const itemIdsOf = useCallback((sectionKey: string): string[] => {
    const stage = stageRef.current;
    if (!stage) return [];
    const ids: string[] = [];
    for (const el of stage.querySelectorAll<HTMLElement>("[data-edit-item]")) {
      const [section, id] = (el.dataset.editItem ?? "").split("|");
      if (section === sectionKey && id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }, []);

  const selectItem = useCallback(
    (
      sectionKey: string,
      id: string,
      element: HTMLElement,
      imageField?: "image" | "secondaryImage",
    ) => {
      const ids = itemIdsOf(sectionKey);
      const own = blocks.find((item) => `${page}:${item.key}` === sectionKey);
      const label =
        own?.itemLabel ??
        blocks.map((item) => item.itemLabels?.[sectionKey]).find(Boolean);
      if (!label) return;

      const rect = element.getBoundingClientRect();
      // Escala da tela → px do desenho (as barras são `fixed`, zoom do site).
      const zoom = cssZoom();
      setConfirmingRemove(false);
      setSelection({
        sectionKey,
        id,
        itemLabel: label,
        index: Math.max(0, ids.indexOf(id)),
        total: ids.length,
        rect: { top: rect.top / zoom, left: rect.left / zoom, width: rect.width / zoom },
        imageField,
        href: element.dataset.editHref,
      });
    },
    [blocks, itemIdsOf, page],
  );

  // A barrinha é posicionada em coordenadas de TELA: rolar a página a deixaria
  // para trás. Sai de cena na rolagem — voltar é um clique no item.
  useEffect(() => {
    if (!selection) return;
    const hide = () => {
      setSelection(null);
      setConfirmingRemove(false);
    };
    window.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide);
      window.removeEventListener("resize", hide);
    };
  }, [selection]);

  /**
   * Mover, acrescentar e remover item gravam NA HORA, fora do rascunho.
   *
   * São mudanças de ESTRUTURA, como a troca de arte: o item novo precisa
   * existir no banco para receber texto, e guardar "removi o terceiro" num
   * rascunho que ainda não foi publicado é como a tela e o banco começam a
   * discordar sobre o que existe.
   */
  async function runItemAction(action: () => Promise<{ ok: boolean; message?: string }>, done: string) {
    setItemBusy(true);
    const result = await runAction(action, { ok: false, message: ACTION_FAILED_MESSAGE });
    setItemBusy(false);
    setSelection(null);
    setConfirmingRemove(false);

    if (!result.ok) {
      toastError(result.message ?? "Não foi possível alterar a lista.");
      return;
    }
    toastOk(done);
    router.refresh();
  }

  /** Link do banner: grava na hora. `false` mantém o painel aberto com o texto. */
  async function saveBannerLink(href: string | null): Promise<boolean> {
    if (!selection) return false;
    const { sectionKey, id } = selection;
    const result = await runAction<{ ok: boolean; message?: string }>(
      () => saveItemFieldsAction({ sectionKey, id, fields: { href: href ?? "" } }),
      { ok: false, message: ACTION_FAILED_MESSAGE },
    );
    if (!result.ok) {
      toastError(result.message ?? "Não foi possível salvar o link.");
      return false;
    }
    setSelection(null);
    toastOk(href ? "Link do banner salvo." : "Banner sem link.");
    router.refresh();
    return true;
  }

  function moveItem(direction: -1 | 1) {
    if (!selection) return;
    const ids = itemIdsOf(selection.sectionKey);
    const from = ids.indexOf(selection.id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    [next[from], next[to]] = [next[to], next[from]];

    void runItemAction(
      () => reorderSectionItemsAction(selection.sectionKey, next),
      `${selection.itemLabel} movido.`,
    );
  }

  /**
   * Acrescenta um item ao fim da lista.
   *
   * Em lista de ARTES, NÃO grava nada agora: só marca o que será criado e abre
   * o seletor de arquivo. O item nasce junto com a arte, em `handleImage` —
   * item de imagem sem arquivo não desenha nada na loja, e desistir do seletor
   * não pode deixar esse fantasma para trás.
   */
  async function addToList(sectionKey: string, itemLabel: string, imageField?: string) {
    setSelection(null);
    setConfirmingRemove(false);

    if (imageField) {
      pendingImage.current = { kind: "new-item", sectionKey, itemLabel, field: imageField };
      fileRef.current?.click();
      return;
    }

    setItemBusy(true);
    const created = await runAction(() => addSectionItemAction(sectionKey, itemLabel), {
      ok: false,
      reason: "error",
      message: ACTION_FAILED_MESSAGE,
    });
    setItemBusy(false);

    if (!created.ok) {
      toastError(created.message ?? "Não foi possível adicionar.");
      return;
    }

    toastOk(`${itemLabel} adicionado no fim da lista.`);
    router.refresh();
  }

  function addItem() {
    if (!selection) return;
    void addToList(selection.sectionKey, selection.itemLabel, selection.imageField);
  }

  function removeItem() {
    if (!selection) return;
    void runItemAction(
      () => deleteSectionItemAction(selection.sectionKey, selection.id),
      `${selection.itemLabel} removido.`,
    );
  }

  async function handleImage(file: File) {
    const pending = pendingImage.current;
    pendingImage.current = null;
    if (!pending) return;

    // O item de lista nasce AQUI, com o arquivo em mãos (ver `PendingImage`).
    let target = pending;
    if (pending.kind === "new-item") {
      setItemBusy(true);
      const created = await runAction(
        () => addSectionItemAction(pending.sectionKey, pending.itemLabel),
        { ok: false, reason: "error", message: ACTION_FAILED_MESSAGE },
      );
      setItemBusy(false);
      if (!created.ok) {
        toastError(created.message ?? "Não foi possível adicionar.");
        return;
      }
      target = {
        kind: "item",
        sectionKey: pending.sectionKey,
        id: created.data.id,
        field: pending.field,
      };
    }
    const pendingUpload = target as Exclude<PendingImage, { kind: "new-item" }>;

    const form = new FormData();
    form.set("image", file, file.name);
    if (pendingUpload.kind === "section") {
      form.set("key", pendingUpload.key);
      if (pendingUpload.slot) form.set("slot", pendingUpload.slot);
    } else {
      form.set("sectionKey", pendingUpload.sectionKey);
      form.set("id", pendingUpload.id);
      form.set("field", pendingUpload.field);
    }

    const result = await runAction<{ ok: boolean; message?: string }>(
      () =>
        pendingUpload.kind === "section"
          ? uploadSectionImageAction(form)
          : uploadItemImageAction(form),
      { ok: false, message: ACTION_FAILED_UPLOAD_MESSAGE },
    );

    if (!result.ok) {
      toastError(result.message ?? "Não foi possível enviar a imagem.");
      return;
    }
    toastOk("Imagem publicada.");
    router.refresh();
  }

  async function runVideo(action: () => Promise<{ ok: boolean; message?: string }>, done: string) {
    setVideoBusy(true);
    const result = await runAction(action, { ok: false, message: ACTION_FAILED_MESSAGE });
    setVideoBusy(false);
    setVideoProgress(null);
    if (!result.ok) {
      toastError(result.message ?? "Não foi possível salvar o vídeo.");
      return;
    }
    toastOk(done);
    setVideo(null);
    router.refresh();
  }

  function handleVideoFile(file: File) {
    if (!video) return;
    const key = video.key;
    setVideoProgress(0);
    void runVideo(async () => {
      const sent = await uploadSectionVideo(key, file, setVideoProgress);
      if (!sent.ok) return sent;
      return videoUploadedAction();
    }, "Vídeo publicado.");
  }

  async function publish() {
    if (!dirty || publishing) return;
    setPublishing(true);

    const texts: Record<string, Record<string, string>> = {};
    const items: Record<string, { sectionKey: string; id: string; fields: Record<string, string> }> = {};

    for (const [key, value] of Object.entries(draft)) {
      if (key.startsWith(ITEM_PREFIX)) {
        const [sectionKey, id, field] = key.slice(ITEM_PREFIX.length).split("|");
        if (!sectionKey || !id || !field) continue;
        const bucket = (items[`${sectionKey}|${id}`] ??= { sectionKey, id, fields: {} });
        bucket.fields[field] = value;
        continue;
      }
      const [pageKey, section, field] = key.split(":");
      if (!pageKey || !section || !field) continue;
      (texts[`${pageKey}:${section}`] ??= {})[field] = value;
    }

    const result = await runAction(
      () =>
        publishPageAction({
          page,
          texts,
          items: Object.values(items),
          order: [
            ...order.map((key) => ({ key: `${page}:${key}`, hidden: false })),
            ...hidden.map((key) => ({ key: `${page}:${key}`, hidden: true })),
          ],
        }),
      { ok: false, reason: "error", message: ACTION_FAILED_MESSAGE },
    );

    setPublishing(false);
    if (!result.ok) {
      toastError(result.message ?? "Não foi possível publicar.");
      return;
    }
    toastOk("Página publicada.");
    router.refresh();
  }

  function discard() {
    // Recarrega do servidor: o texto editado vive no DOM, e desfazer campo a
    // campo seria reconstruir o que o servidor já sabe desenhar.
    setDraft({});
    setOrder(initialOrder);
    setHidden(initialHidden);
    router.refresh();
  }

  const visibleBlocks = order
    .map((key) => blocks.find((block) => block.key === key))
    .filter((block): block is EditorBlock => Boolean(block));

  const changes = Object.keys(draft).length;

  return (
    <div className="flex flex-col gap-[16px]">
      {/* Barra de ações: fica ACIMA e atravessa a largura toda, então a área da
          página não perde espaço para ela — era o que mais apertava a maquete. */}
      <div className="sticky top-[12px] z-20 flex flex-wrap items-center gap-[12px] rounded-[16px] border border-brand-border bg-brand-surface/95 px-[16px] py-[12px] backdrop-blur-[10px]">
        {/* Com a ordem travada (a ordem mora em "Organizar seções") o painel
            lateral só teria explicações — some, junto com o botão (2026-10-01,
            "deixar clean"). O nome da página já está no cabeçalho. */}
        {orderLocked ? null : (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={sidebarOpen}
            className="flex h-[38px] items-center gap-[8px] rounded-full border border-white/15 px-[14px] font-poppins text-[13px] text-white transition-colors hover:bg-white/5"
          >
            <span aria-hidden>{sidebarOpen ? "◀" : "▶"}</span>
            Seções
          </button>
        )}

        <div className="flex items-center gap-[6px] rounded-full border border-white/15 p-[3px]">
          {(["fit", "100"] as const).map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setZoom(level)}
              aria-pressed={zoom === level}
              className={cn(
                "h-[30px] rounded-full px-[12px] font-poppins text-[12px] transition-colors",
                zoom === level ? "bg-brand-orange text-black" : "text-white/70 hover:text-white",
              )}
            >
              {level === "fit" ? "Ajustar" : "100%"}
            </button>
          ))}
        </div>

        <p role="status" className="font-helvetica text-[12px] text-brand-fg-subtle">
          {dirty
            ? `Alterações não publicadas${changes > 0 ? ` (${changes} ${changes === 1 ? "texto" : "textos"})` : ""}`
            : "Tudo publicado"}
        </p>

        <div className="ml-auto flex items-center gap-[10px]">
          <button
            type="button"
            onClick={discard}
            disabled={!dirty || publishing}
            className="h-[38px] rounded-full border border-white/20 px-[18px] font-poppins text-[13px] font-semibold text-white transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
          >
            DESCARTAR
          </button>
          <button
            type="button"
            onClick={publish}
            disabled={!dirty || publishing}
            className="h-[38px] rounded-full bg-brand-orange px-[22px] font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {publishing ? "PUBLICANDO..." : "PUBLICAR"}
          </button>
        </div>
      </div>

      <div className="flex items-start gap-[16px]">
        {sidebarOpen && !orderLocked ? (
          // `sticky`: a lista acompanha a rolagem da página em vez de exigir uma
          // rolagem própria — foi o que tirou a segunda barra de rolagem.
          <aside className="sticky top-[84px] w-[290px] shrink-0">
            <div className="scrollbar-orange max-h-[calc(var(--dvh)-140px)] overflow-y-auto rounded-[20px] border border-brand-border bg-[image:var(--brand-surface-fill)] p-[16px]">
              <h2 className="font-helvetica text-[15px] font-bold text-white">Seções</h2>
              <p className="mt-[6px] font-helvetica text-[12px] leading-[17px] text-brand-fg-subtle">
                Arraste para reordenar; o olho esconde da loja. Na página, clique no texto para editar
                e na imagem para trocar.
              </p>

              {orderLocked ? (
                <p className="mt-[12px] rounded-[12px] border border-brand-border bg-black/30 p-[12px] font-helvetica text-[12px] leading-[17px] text-brand-fg-muted">
                  A ordem das seções, o que aparece e os blocos novos ficam no{" "}
                  <a href="/admin/paginas" className="text-brand-orange underline-offset-2 hover:underline">
                    construtor de páginas
                  </a>
                  . Aqui você edita os textos e as imagens das seções do desenho.
                </p>
              ) : (
                <SectionOrderList
                  blocks={blocks}
                  order={order}
                  hidden={hidden}
                  onChange={(nextOrder, nextHidden) => {
                    setOrder(nextOrder);
                    setHidden(nextHidden);
                  }}
                />
              )}

              <p className="mt-[14px] font-helvetica text-[11px] leading-[15px] text-brand-fg-subtle">
                Imagens são publicadas na hora, ao escolher o arquivo.
              </p>
            </div>
          </aside>
        ) : null}

        {/* SEM rolagem própria: quem rola é a página do painel. Com uma área
            rolável aqui dentro havia duas barras (e uma horizontal) para
            percorrer a mesma página. A barra de ações e a lista ficam fixas, o
            que era o motivo de ter criado a rolagem interna.
            No "100%" a maquete é maior que a área: aí sim ela rola na
            horizontal, porque é o que "tamanho real" significa. */}
        <div
          ref={outerRef}
          className={cn(
            "min-w-0 flex-1 rounded-[20px] border border-brand-border bg-brand-bg",
            zoom === "100" ? "scrollbar-orange overflow-x-auto" : "overflow-hidden",
          )}
        >
          {/* Espaçador com a altura JÁ REDUZIDA: `transform` não ocupa espaço no
              fluxo, então sem ele a área rolaria o tamanho da página inteira em
              escala 1 e sobraria um vazio enorme embaixo. */}
          <div style={{ height: height || undefined, width: PAGE_WIDTH * scale }}>
            <div
              ref={(node) => {
                innerRef.current = node;
                stageRef.current = node;
              }}
              onMouseDown={onStageMouseDown}
              // Dimensão recomendada ao passar o mouse numa imagem editável
              // (2026-10-06): o clique abre direto o seletor de arquivo, então
              // é aqui que o admin vê o tamanho ideal. `title` nativo: zero
              // estado, e só é escrito uma vez por elemento.
              onMouseOver={(event) => {
                const el = (event.target as HTMLElement).closest<HTMLElement>(
                  "[data-edit-image], [data-edit-item], [data-edit-add]",
                );
                if (!el || el.title) return;
                const hint = imageHintFor(el.dataset);
                if (hint) el.title = `Recomendado: ${hint}`;
              }}
              // Dentro do editor NADA navega. A seleção roda no `mousedown`, e
              // `preventDefault` ali não cancela o `click` de um link — o card do
              // hero (um `<a>`) levava à página do jogo em vez de ser selecionado
              // (2026-09-25). A captura cancela antes de o link agir.
              onClickCapture={(event) => {
                if ((event.target as HTMLElement).closest("a")) event.preventDefault();
              }}
              className="site-edit-stage origin-top-left"
              style={{ width: PAGE_WIDTH, transform: `scale(${scale})` }}
            >
              {/* `overflow-x-clip` como a moldura da loja faz no frame: o que
                  sangra para fora dos 1820px (o hero aberto, os brilhos) é
                  cortado em vez de virar rolagem horizontal. `clip` e não
                  `hidden` — `hidden` criaria um container de rolagem e quebraria
                  as animações presas à rolagem. */}
              <div className="mx-auto w-[1820px] overflow-x-clip pt-[37px] pb-[100px]">
                {visibleBlocks.map((block, index) => (
                  <div key={block.key} style={index === 0 ? undefined : { marginTop: block.gap }}>
                    {block.node}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {selection ? (
        <ItemToolbar
          selection={selection}
          busy={itemBusy}
          confirmingRemove={confirmingRemove}
          onMove={moveItem}
          onChangeImage={() => {
            if (!selection?.imageField) return;
            pendingImage.current = {
              kind: "item",
              sectionKey: selection.sectionKey,
              id: selection.id,
              field: selection.imageField,
            };
            fileRef.current?.click();
          }}
          // Só sessões que declaram seletor de jogo (`list.game` no catálogo).
          games={gameSectionKeys.has(selection.sectionKey) ? games : undefined}
          onPickGame={(gameId) =>
            void runItemAction(
              () => setSectionItemGameAction(selection.sectionKey, selection.id, gameId),
              `Jogo do ${selection.itemLabel} trocado.`,
            )
          }
          onSaveLink={selection.sectionKey === HERO_BANNER_LIST ? saveBannerLink : undefined}
          onAdd={addItem}
          onAskRemove={() => setConfirmingRemove(true)}
          onConfirmRemove={removeItem}
          onCancel={() => setConfirmingRemove(false)}
        />
      ) : null}

      {video ? (
        <VideoToolbar
          key={video.key + video.current + video.link}
          selection={video}
          busy={videoBusy}
          progress={videoProgress}
          onClose={() => setVideo(null)}
          onChangeCover={() => {
            pendingImage.current = { kind: "section", key: video.key };
            setVideo(null);
            fileRef.current?.click();
          }}
          onPickVideo={() => videoFileRef.current?.click()}
          onSaveLink={(url) =>
            void runVideo(() => saveVideoLinkAction(video.key, url), "Link do vídeo salvo.")
          }
          onRemove={() => void runVideo(() => removeVideoAction(video.key), "Vídeo removido.")}
        />
      ) : null}

      {richEditing ? <RichToolbar target={richEditing} /> : null}

      <input
        ref={videoFileRef}
        type="file"
        accept={VIDEO_ACCEPT}
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) handleVideoFile(file);
        }}
      />

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void handleImage(file);
        }}
      />
    </div>
  );
}

/**
 * Torna UM elemento editável, com teclado previsível.
 *
 * `contentEditable` puro aceitaria HTML colado de qualquer lugar; o `paste` é
 * interceptado e só o texto entra. Enter confirma (é um título, não um editor
 * de texto); Shift+Enter quebra linha, porque respostas do FAQ e o título do
 * vídeo têm mais de uma. Esc desfaz.
 *
 * ── Campos FORMATADOS (`data-edit-rich`, 2026-10-01) ───────────────────────
 * O elemento é editado JÁ formatado (negrito aparece em negrito), com a barra
 * `RichToolbar`. Na volta, `domToRich` lê o DOM pela allowlist e grava o
 * formato restrito de `richText.tsx` — nunca HTML. Sem o atributo, o campo
 * continua TEXTO PURO: números do contador, links e nomes não podem ganhar
 * marcação que quebraria quem os lê.
 */
export type RichEditing = {
  element: HTMLElement;
  align: RichAlign | null;
  setAlign: (align: RichAlign | null) => void;
  /** Encerra a edição (salvando). Usado quando o foco sai pela barra. */
  finish: () => void;
};

function startEditing(
  element: HTMLElement,
  draftKey: string,
  commit: (key: string, value: string) => void,
  point?: { x: number; y: number },
  onRich?: (editing: RichEditing | null) => void,
) {
  if (!draftKey || element.isContentEditable) return;

  const rich = element.dataset.editRich !== undefined;
  const originalText = element.textContent ?? "";
  const originalHtml = element.innerHTML;
  let align: RichAlign | null = null;
  let originalValue = originalText.trim();

  if (rich) {
    // O alinhamento escolhido vem num invólucro (`RichText`); na edição ele
    // vira o `text-align` do próprio elemento, e o invólucro sai.
    const wrapper = element.querySelector<HTMLElement>(":scope > [data-rich-align]");
    if (element.dataset.richAlign) {
      // Bloco que desenha o alinhamento nele mesmo (resposta do FAQ, em parágrafos).
      align = element.dataset.richAlign as RichAlign;
    } else if (wrapper && element.children.length === 1) {
      align = (wrapper.dataset.richAlign as RichAlign) ?? null;
      wrapper.replaceWith(...Array.from(wrapper.childNodes));
    }
    element.style.textAlign = align ?? "";
    originalValue = finalValue(element, align);
    element.contentEditable = "true";
  } else {
    element.contentEditable = "plaintext-only";
  }
  element.spellcheck = false;
  element.dataset.editing = "true";
  element.focus({ preventScroll: true });

  // Cursor ONDE a pessoa clicou: como o gesto teve o padrão cancelado, o
  // navegador não o posiciona sozinho.
  if (point) {
    const range = document.caretRangeFromPoint?.(point.x, point.y);
    if (range) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }

  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    element.removeEventListener("blur", onBlur);
    element.removeEventListener("keydown", onKey);
    element.removeEventListener("paste", onPaste);
    element.contentEditable = "false";
    delete element.dataset.editing;
    onRich?.(null);

    if (rich) {
      const value = finalValue(element, align);
      if (!save || value === originalValue) {
        element.innerHTML = originalHtml;
        element.style.textAlign = "";
        return;
      }
      commit(draftKey, value);
      return;
    }

    const value = (element.textContent ?? "").replace(/[ \t]+/g, " ").trim();
    if (!save || value === originalText.trim()) {
      element.textContent = originalText;
      return;
    }
    element.textContent = value;
    commit(draftKey, value);
  };

  // Foco indo para a barra de formatação NÃO encerra a edição.
  const onBlur = (event: FocusEvent) => {
    const next = event.relatedTarget as HTMLElement | null;
    if (rich && next?.closest("[data-rich-toolbar]")) return;
    finish(true);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      finish(true);
    }
    if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  };
  const onPaste = (event: ClipboardEvent) => {
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") ?? "";
    document.execCommand("insertText", false, text.replace(/[ \t]+/g, " "));
  };

  element.addEventListener("blur", onBlur);
  element.addEventListener("keydown", onKey);
  element.addEventListener("paste", onPaste);

  if (rich && onRich) {
    const editing: RichEditing = {
      element,
      align,
      setAlign: (next) => {
        align = next;
        element.style.textAlign = next ?? "";
        onRich({ ...editing, align: next });
      },
      finish: () => finish(true),
    };
    onRich(editing);
  }
}

function orderChanged(
  order: string[],
  hidden: string[],
  initialOrder: string[],
  initialHidden: string[],
): boolean {
  return order.join("|") !== initialOrder.join("|") || hidden.join("|") !== initialHidden.join("|");
}
