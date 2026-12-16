"use client";

import * as Popover from "@radix-ui/react-popover";
import { useId, useState } from "react";
import { bannerLinkKind, MAX_BANNER_LINK, parseBannerLink, type BannerLinkKind } from "@/features/site/bannerLink";
import { cn } from "@/lib/cn";

const KINDS: { value: BannerLinkKind; label: string; hint: string }[] = [
  { value: "none", label: "Sem link", hint: "O banner é só imagem." },
  { value: "internal", label: "Página do site", hint: "Abre na mesma aba. Pode colar o endereço da página." },
  { value: "external", label: "Link externo", hint: "Abre em uma nova aba." },
];

/**
 * Para onde o banner leva (2026-12-16) — o MESMO formulário no banner da home
 * (edição no desenho) e no do jogo (builder). `onSave` devolve `true` quando
 * gravou, e só então o painel fecha: erro mantém o que foi digitado.
 */
export function BannerLinkEditor({
  href,
  disabled,
  onSave,
  triggerClassName,
  children,
  label,
}: {
  href: string | null | undefined;
  disabled?: boolean;
  onSave: (href: string | null) => Promise<boolean>;
  triggerClassName: string;
  children: React.ReactNode;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger disabled={disabled} aria-label={label} title={label} className={triggerClassName}>
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          align="start"
          collisionPadding={12}
          className="z-[60] w-[min(360px,calc(var(--vw)-24px))] rounded-[20px] border border-brand-border bg-brand-surface p-[16px] shadow-[0_16px_40px_rgba(0,0,0,.5)]"
        >
          <LinkForm href={href ?? null} onSave={onSave} onDone={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Separado para nascer de novo a cada abertura, com o valor gravado. */
function LinkForm({
  href,
  onSave,
  onDone,
}: {
  href: string | null;
  onSave: (href: string | null) => Promise<boolean>;
  onDone: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState<BannerLinkKind>(bannerLinkKind(href));
  const [typed, setTyped] = useState(href ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const parsed = parseBannerLink(kind, typed);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setSaving(true);
    const saved = await onSave(parsed.href);
    setSaving(false);
    if (saved) onDone();
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        // O React repassa o envio pela árvore, e não pelo DOM: sem isto, um
        // formulário em volta do botão também seria enviado.
        event.stopPropagation();
        void save();
      }}
      className="flex flex-col gap-[12px]"
    >
      <p className="font-poppins text-[14px] font-bold text-white">Ao clicar no banner</p>
      <div role="radiogroup" aria-label="Ao clicar no banner" className="flex flex-wrap gap-[6px]">
        {KINDS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={kind === item.value}
            onClick={() => {
              setKind(item.value);
              setError(null);
            }}
            className={cn(
              "h-[32px] rounded-full border px-[12px] font-poppins text-[12px] transition-colors",
              kind === item.value
                ? "border-brand-orange bg-brand-orange/15 text-white"
                : "border-white/15 text-white/70 hover:text-white",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {kind === "none" ? null : (
        <input
          id={id}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setError(null);
          }}
          autoFocus
          maxLength={MAX_BANNER_LINK}
          aria-label={kind === "internal" ? "Página do site" : "Link externo"}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          placeholder={kind === "internal" ? "/diablo-iv" : "https://discord.gg/…"}
          className="h-[44px] w-full rounded-[12px] border border-white/15 bg-black/40 px-[14px] font-poppins text-[14px] text-white outline-none placeholder:text-white/30 focus:border-brand-orange"
        />
      )}
      <p
        id={`${id}-hint`}
        role={error ? "alert" : undefined}
        className={cn("font-poppins text-[12px] leading-[17px]", error ? "text-red-9" : "text-brand-fg-subtle")}
      >
        {error ?? KINDS.find((item) => item.value === kind)?.hint}
      </p>
      <button
        type="submit"
        disabled={saving}
        className="h-[38px] self-end rounded-full bg-brand-orange px-[22px] font-poppins text-[13px] font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        {saving ? "Salvando…" : "Salvar link"}
      </button>
    </form>
  );
}
