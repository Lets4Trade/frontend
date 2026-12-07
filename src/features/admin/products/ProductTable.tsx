"use client";

import * as Popover from "@radix-ui/react-popover";
import { Copy } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatPrice } from "@/features/game/content";
import { ACTION_FAILED_MESSAGE, runAction } from "@/lib/safeAction";
import { toastError, toastOk } from "@/components/ui/Toasts";
import { deleteProductAction, duplicateProductsAction, saveProductPricesAction } from "./actions";
import { productImage, type AdminProduct } from "./catalog";
import { ConsultToggle } from "./ConsultToggle";
import { editProductHref } from "./links";

/**
 * A lista de Painel → Produtos (2026-10-01, "deixar clean"). Substituiu a grade
 * de cards da vitrine: no painel o que importa é ACHAR o produto, e o card
 * escondia justamente o que diferencia um do outro — o mesmo "Carry de Mapas
 * T15" aparecia quatro vezes, um por servidor, sem dizer qual era qual.
 *
 * Uma linha por produto: arte pequena, nome, jogo, aba, servidor, preço e as
 * duas ações. Abaixo de `md` jogo/aba/servidor vão para baixo do nome —
 * nenhuma coluna rola na horizontal.
 */
/** Servidores de cada jogo, para o destino do "Duplicar" (2026-12-01). */
export type ServersByGame = Record<string, { id: string; label: string }[]>;

export function ProductTable({
  products,
  returnTo,
  serversByGame = {},
}: {
  products: AdminProduct[];
  returnTo?: string | null;
  serversByGame?: ServersByGame;
}) {
  return (
    <div className="overflow-hidden rounded-[18px] border border-brand-border bg-[image:var(--brand-surface-fill)]">
      <table className="w-full table-fixed border-collapse text-left">
        <thead className="border-b border-white/10 font-poppins text-[12px] font-bold tracking-[0.04em] text-brand-fg-subtle uppercase">
          <tr>
            <th scope="col" className="py-[12px] pr-[12px] pl-[18px]">
              Produto
            </th>
            <th scope="col" className="hidden w-[170px] px-[12px] py-[12px] md:table-cell">
              Jogo
            </th>
            <th scope="col" className="hidden w-[150px] px-[12px] py-[12px] lg:table-cell">
              Aba
            </th>
            <th scope="col" className="hidden w-[180px] px-[12px] py-[12px] md:table-cell">
              Servidor
            </th>
            <th scope="col" className="w-[110px] px-[12px] py-[12px] text-right">
              Preço
            </th>
            <th scope="col" className="w-[150px] py-[12px] pr-[18px] pl-[12px] text-right">
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {products.map((product) => (
            <Row key={product.id} product={product} returnTo={returnTo} servers={serversByGame[product.game.id] ?? []} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({
  product,
  returnTo,
  servers,
}: {
  product: AdminProduct;
  returnTo?: string | null;
  servers: { id: string; label: string }[];
}) {
  const image = productImage(product.imageUrl);
  const where = [product.game.name, product.tabLabel, product.server?.label].filter(Boolean).join(" · ");

  return (
    <tr className="transition-colors hover:bg-white/[0.03]">
      <td className="py-[10px] pr-[12px] pl-[18px]">
        <div className="flex min-w-0 items-center gap-[12px]">
          <span className="relative size-[44px] shrink-0 overflow-hidden rounded-[10px] border border-white/10 bg-[#2f2f2f]">
            {image ? <Image unoptimized src={image.src} alt="" fill sizes="44px" className="object-cover" /> : null}
          </span>
          <span className="min-w-0">
            <Link
              href={editProductHref(product.id, returnTo)}
              className="block truncate font-poppins text-[15px] font-semibold text-white hover:underline"
            >
              {product.name}
            </Link>
            {/* Oculto do site (2026-11-17): continua aqui, some da loja. */}
            {product.isHidden ? (
              <span className="mt-[2px] inline-block rounded-full border border-white/20 px-[8px] font-poppins text-[11px] font-bold text-white/70">
                Oculto da loja
              </span>
            ) : null}
            {/* "Consulte aqui" (2026-12-07): sem preço na loja. */}
            {product.consultOnly && product.tabLayout === "CATALOG" ? (
              <span className="mt-[2px] ml-[4px] inline-block rounded-full border border-[#25d366]/50 px-[8px] font-poppins text-[11px] font-bold text-[#25d366] first:ml-0">
                Consulte aqui
              </span>
            ) : null}
            {/* Telas estreitas: o que as colunas escondidas diriam. */}
            <span className="block truncate font-helvetica text-[12px] text-brand-fg-subtle md:hidden">{where}</span>
            {product.tabLabel ? (
              <span className="hidden truncate font-helvetica text-[12px] text-brand-fg-subtle md:block lg:hidden">
                {product.tabLabel}
              </span>
            ) : null}
          </span>
        </div>
      </td>
      <td className="hidden truncate px-[12px] font-helvetica text-[14px] text-white/80 md:table-cell">
        {product.game.name}
      </td>
      <td className="hidden truncate px-[12px] font-helvetica text-[14px] text-white/80 lg:table-cell">
        {product.tabLabel ?? "-"}
      </td>
      <td className="hidden truncate px-[12px] font-helvetica text-[14px] text-white/80 md:table-cell">
        {product.server?.label ?? "-"}
      </td>
      <td className="px-[12px] text-right font-poppins text-[14px] font-semibold whitespace-nowrap text-white">
        {formatPrice(product.priceCents)}
      </td>
      <td className="py-[10px] pr-[18px] pl-[12px]">
        <div className="flex items-center justify-end gap-[8px]">
          <Link
            href={editProductHref(product.id, returnTo)}
            aria-label={`Editar ${product.name}`}
            className="flex size-[36px] items-center justify-center rounded-[10px] border border-white/10 transition-colors hover:bg-white/5"
          >
            <Image unoptimized src="/icons/admin/pen.svg" alt="" width={16} height={16} aria-hidden className="size-[16px]" />
          </Link>
          {product.tabLayout === "CATALOG" ? <ConsultButton product={product} /> : null}
          <DuplicateButton product={product} servers={servers} />
          <DeleteButton id={product.id} name={product.name} />
        </div>
      </td>
    </tr>
  );
}

/**
 * "Consulte aqui" (2026-12-07, pedido do usuário): o WhatsApp liga e desliga
 * NA HORA, sem abrir o produto. Passa pela mesma rota do "Editar preços", com
 * o preço lido como trava (mudou desde que a lista abriu = recusa e recarrega).
 */
function ConsultButton({ product }: { product: AdminProduct }) {
  const router = useRouter();
  const [isSaving, startSave] = useTransition();
  const on = Boolean(product.consultOnly);

  function toggle() {
    startSave(async () => {
      const result = await runAction(
        () =>
          saveProductPricesAction(product.game.id, [
            { id: product.id, expectedPriceCents: product.priceCents, consultOnly: !on },
          ]),
        { ok: false as const, message: ACTION_FAILED_MESSAGE },
      );
      if (!result.ok) {
        toastError(result.message);
        router.refresh();
        return;
      }
      toastOk(on ? `${product.name} voltou a ter preço na loja.` : `${product.name} agora é "Consulte aqui".`);
      router.refresh();
    });
  }

  return (
    <ConsultToggle
      on={on}
      busy={isSaving}
      name={product.name}
      onClick={toggle}
      className="size-[36px] rounded-[10px] border-white/10"
    />
  );
}

/**
 * Duplicar (2026-12-01, pedido do usuário: o mesmo "Duplicar" do Editar preços
 * em cada produto da lista). Mesma ação e mesmas regras: no MESMO servidor a
 * cópia ganha "(cópia)" no nome; em OUTRO servidor do jogo leva o mesmo nome e
 * a categoria irmã do destino. Grava na hora.
 */
function DuplicateButton({ product, servers }: { product: AdminProduct; servers: { id: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [isDuplicating, startDuplicate] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const others = servers.filter((server) => server.id !== product.serverId);

  function confirmDuplicate() {
    startDuplicate(async () => {
      const result = await runAction(
        () => duplicateProductsAction(product.game.id, [product.id], target || null),
        { ok: false as const, message: ACTION_FAILED_MESSAGE },
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setError(null);
      setTarget("");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <Popover.Trigger
        aria-label={`Duplicar ${product.name}`}
        title="Duplicar"
        className="flex size-[36px] items-center justify-center rounded-[10px] border border-white/10 text-white transition-colors hover:bg-white/5"
      >
        <Copy aria-hidden className="size-[16px]" />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          side="left"
          sideOffset={8}
          className="brand-select-panel z-50 w-[280px] rounded-[20px] border border-brand-border bg-brand-surface p-[16px] shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
        >
          <p className="font-helvetica text-[14px] leading-[20px] text-white">
            Duplicar <span className="font-bold">{product.name}</span>?
          </p>

          {others.length > 0 ? (
            <label className="mt-[12px] block font-helvetica text-[12px] text-brand-fg-subtle">
              Onde
              <select
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                className="mt-[4px] h-[36px] w-full rounded-[10px] border border-white/10 bg-brand-surface px-[10px] font-helvetica text-[13px] text-white"
              >
                <option value="">Mesmo servidor</option>
                {others.map((server) => (
                  <option key={server.id} value={server.id}>
                    {server.label}
                  </option>
                ))}
              </select>
              <span className="mt-[4px] block">
                {target ? "Mesmo nome, na categoria igual do servidor escolhido." : "A cópia ganha “(cópia)” no nome."}
              </span>
            </label>
          ) : (
            <p className="mt-[4px] font-helvetica text-[12px] text-brand-fg-subtle">
              A cópia fica no mesmo lugar, com “(cópia)” no nome.
            </p>
          )}

          {error ? (
            <p role="alert" className="mt-2 font-helvetica text-[13px] text-red-9">
              {error}
            </p>
          ) : null}

          <div className="mt-[14px] flex gap-[10px]">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-[36px] flex-1 rounded-full border border-white/10 bg-[image:var(--brand-surface-fill)] font-poppins text-[13px] font-bold text-white transition-opacity hover:opacity-90"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmDuplicate}
              disabled={isDuplicating}
              className="h-[36px] flex-1 rounded-full border border-white/15 bg-brand-orange font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isDuplicating ? "Duplicando…" : "Duplicar"}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Excluir com confirmação num popover (o produto sai da loja; pedidos antigos ficam). */
function DeleteButton({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [isDeleting, startDelete] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function confirmDelete() {
    startDelete(async () => {
      const result = await runAction(() => deleteProductAction(id), {
        ok: false,
        message: ACTION_FAILED_MESSAGE,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setError(null);
      setOpen(false);
    });
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`Excluir ${name}`}
        className="flex size-[36px] items-center justify-center rounded-[10px] border border-white/10 transition-colors hover:bg-white/5"
      >
        <Image unoptimized src="/icons/admin/trash.svg" alt="" width={16} height={16} aria-hidden className="size-[16px]" />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          side="left"
          sideOffset={8}
          className="brand-select-panel z-50 w-[260px] rounded-[20px] border border-brand-border bg-brand-surface p-[16px] shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
        >
          <p className="font-helvetica text-[14px] leading-[20px] text-white">
            Excluir <span className="font-bold">{name}</span> da loja?
          </p>
          <p className="mt-[4px] font-helvetica text-[12px] text-brand-fg-subtle">
            Dá para reativar depois, na aba do jogo.
          </p>

          {error ? (
            <p role="alert" className="mt-2 font-helvetica text-[13px] text-red-9">
              {error}
            </p>
          ) : null}

          <div className="mt-[14px] flex gap-[10px]">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-[36px] flex-1 rounded-full border border-white/10 bg-[image:var(--brand-surface-fill)] font-poppins text-[13px] font-bold text-white transition-opacity hover:opacity-90"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={isDeleting}
              className="h-[36px] flex-1 rounded-full border border-white/15 bg-brand-orange font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isDeleting ? "Excluindo…" : "Excluir"}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
