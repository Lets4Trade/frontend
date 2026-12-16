import Link from "next/link";
import type { ReactNode } from "react";
import { bannerLinkKind } from "@/features/site/bannerLink";

/**
 * Banner clicável (2026-12-16): página do site abre na mesma aba, link externo
 * em outra (`noopener`: o destino não alcança a nossa aba). Sem link, só a arte.
 *
 * `label` é o nome do link para leitor de tela — a arte da home tem `alt` vazio.
 */
export function BannerAnchor({
  href,
  label,
  className,
  children,
}: {
  href: string | null | undefined;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const kind = bannerLinkKind(href);
  if (!href || kind === "none") return <>{children}</>;
  if (kind === "external") {
    return (
      <a
        href={href.trim()}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label={`${label} (abre em outra aba)`}
        className={className}
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={href.trim()} draggable={false} aria-label={label} className={className}>
      {children}
    </Link>
  );
}
