import { getLayoutContent } from "@/features/site/layoutContent";
import { renderSiteIcon, SITE_ICONS } from "@/features/site/siteIcon";

/**
 * `/favicon/96.png` e irmãos — ver `features/site/siteIcon.ts`.
 *
 * Endereço FIXO (o Google pede que a URL do favicon não mude) e gerado uma vez:
 * fica em cache e só é refeito quando o painel salva (`LAYOUT_TAG`, declarada na
 * leitura de `getLayoutContent`) ou a cada hora.
 */
export const dynamic = "force-static";
export const revalidate = 3600;
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(SITE_ICONS).map((file) => ({ file }));
}

/** Cópia de reserva em `public/icons`: sem arte no painel, ou com a API fora. */
const FALLBACK: Record<string, string> = {
  "512.png": "/icons/app-512.png",
  "maskable.png": "/icons/app-512.png",
  "apple.png": "/icons/apple-touch-icon.png",
};

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const variant = SITE_ICONS[file];
  if (!variant) return new Response(null, { status: 404 });

  try {
    const source = (await getLayoutContent()).text("icone").imageUrl;
    if (source) {
      const response = await fetch(source, { signal: AbortSignal.timeout(5000), next: { revalidate } });
      if (response.ok) {
        const png = await renderSiteIcon(new Uint8Array(await response.arrayBuffer()), variant);
        return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
      }
    }
  } catch (error) {
    console.error("[favicon] usando a cópia de reserva:", error instanceof Error ? error.message : error);
  }
  return new Response(null, { status: 307, headers: { Location: FALLBACK[file] ?? "/icons/app-192.png" } });
}
