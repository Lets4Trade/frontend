"use client";

import Link, { useLinkStatus } from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Atalho de período com retorno imediato ao clique (pisca enquanto o período novo chega). */
export function PresetLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-full px-[16px] py-[8px] font-poppins text-[13px] font-bold transition-colors",
        active ? "bg-brand-orange text-black" : "bg-white/5 text-white/80 hover:bg-white/10",
      )}
    >
      <Label>{children}</Label>
    </Link>
  );
}

function Label({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={cn(pending && "animate-pulse opacity-60")}>{children}</span>;
}
