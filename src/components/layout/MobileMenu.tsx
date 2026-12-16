"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Image from "next/image";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { buttonVariants } from "@/components/ui/Button";
import type { MenuGame } from "@/features/game/menuGames";
import { cn } from "@/lib/cn";
import { HeaderSearch } from "./HeaderSearch";
import { SupportStatusCard } from "./SupportStatusCard";
import { gameHref } from "@/features/game/href";
import { LogoutButton } from "@/features/auth/LogoutButton";
import { HotFlame } from "@/components/ui/HotFlame";
import { MenuGameThumb } from "@/features/game/MenuGameThumb";

/**
 * Menu do cabeçalho no CELULAR (Figma 2667:1864) — o botão de três linhas ao
 * lado do carrinho.
 *
 * No mobile o cabeçalho só tem logo, selo, carrinho e este botão: busca, jogos,
 * links da loja e conta moram aqui dentro. É uma gaveta (Radix Dialog): foco
 * preso enquanto aberta, Esc fecha, e ela só existe no DOM quando aberta.
 *
 * Tudo que ela mostra já chega pronto do `SiteHeader` (server) — os jogos são
 * a mesma leitura cacheada do menu GAMES.
 */
export function MobileMenu({
  games,
  loggedIn,
  searchPlaceholder,
  signupLabel,
  loginLabel,
  support,
}: {
  games: MenuGame[];
  loggedIn: boolean;
  searchPlaceholder: string;
  signupLabel: string;
  loginLabel: string;
  /** Online/offline + horário (2026-10-16): no celular a pílula não cabe na barra e mora aqui. */
  support: ComponentProps<typeof SupportStatusCard>;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Abrir menu"
        className="-m-[4px] shrink-0 rounded-full p-[4px] transition-opacity hover:opacity-80 md:hidden"
      >
        <Image src="/icons/menu.svg" alt="" width={50} height={50} aria-hidden className="size-[34px]" />
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-[min(var(--vw),380px)] flex-col overflow-y-auto border-l border-brand-border bg-brand-bg px-[25px] pt-[20px] pb-[40px] outline-none">
          <div className="flex items-center justify-between">
            <Dialog.Title className="font-poppins text-[16px] font-bold text-white">Menu</Dialog.Title>
            <Dialog.Close
              aria-label="Fechar menu"
              className="flex size-[42px] items-center justify-center rounded-full border border-white/15 font-poppins text-[18px] text-white"
            >
              ✕
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Busca, jogos e links da loja.
          </Dialog.Description>

          <div className="mt-[20px]">
            <HeaderSearch placeholder={searchPlaceholder} variant="menu" onNavigate={close} />
          </div>

          <div className="mt-[20px]">
            <SupportStatusCard {...support} />
          </div>

          <nav aria-label="Loja" className="mt-[28px] flex flex-col gap-[4px]">
            <MenuLink href="/" onClick={close}>Home</MenuLink>
            <MenuLink href="/fidelidade" onClick={close}>Fidelidade</MenuLink>
            <MenuLink href="/venda" onClick={close}>Venda pra nós</MenuLink>
            {/* Conta junto dos outros atalhos (2026-11-02, pedido do usuário):
                no fim da gaveta, depois de todos os jogos, ninguém os achava. */}
            {loggedIn ? (
              <>
                <MenuLink href="/conta/pedidos" onClick={close}>Meus pedidos</MenuLink>
                <MenuLink href="/conta/editar" onClick={close}>Minhas informações</MenuLink>
              </>
            ) : null}
          </nav>

          {games.length > 0 ? (
            <section aria-label="Jogos" className="mt-[24px]">
              <h2 className="font-poppins text-[12px] font-medium tracking-[0.12px] text-brand-fg-subtle uppercase">
                Jogos
              </h2>
              <ul className="mt-[8px] flex flex-col gap-[2px]">
                {games.map((game) => (
                  <li key={game.slug}>
                    <Link
                      href={gameHref(game.slug)}
                      onClick={close}
                      className="flex items-center gap-[12px] rounded-[12px] px-[8px] py-[8px] font-poppins text-[15px] text-white transition-colors hover:bg-white/5"
                    >
                      {/* A mesma moldura do menu GAMES do desktop: o quadrado de
                          36px com `object-cover` cortava os logos largos. */}
                      <MenuGameThumb src={game.image} />
                      <span className="min-w-0 truncate">{game.name}</span>
                      {game.hot ? <HotFlame className="-ml-[5px]" /> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="mt-auto flex flex-col gap-[12px] pt-[28px]">
            {loggedIn ? (
              <>
                {/* Sem isto não havia como sair no celular (2026-11-02): o menu
                    do avatar é `hidden md:block`. Fica no rodapé, longe dos
                    atalhos, para ninguém sair sem querer. */}
                <LogoutButton
                  onStart={close}
                  className="rounded-[12px] px-[8px] py-[10px] text-left font-poppins text-[16px] font-semibold text-white/70 transition-colors hover:bg-white/5 disabled:opacity-60"
                >
                  Sair
                </LogoutButton>
              </>
            ) : (
              <>
                <Link
                  href="/criar-conta"
                  onClick={close}
                  className={cn(buttonVariants({ variant: "outline" }), "w-full")}
                >
                  {signupLabel}
                </Link>
                <Link
                  href="/login"
                  onClick={close}
                  className={cn(buttonVariants({ variant: "cta" }), "w-full")}
                >
                  {loginLabel}
                </Link>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MenuLink({
  href,
  onClick,
  children,
}: {
  href: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="rounded-[12px] px-[8px] py-[10px] font-poppins text-[16px] font-semibold text-white transition-colors hover:bg-white/5"
    >
      {children}
    </Link>
  );
}
