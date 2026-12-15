import sharp from "sharp";

/**
 * O ícone do site em PNG quadrado (2026-12-15). A arte é a do painel
 * (Configurações da loja → Marca → "Ícone da aba do navegador"), que o backend
 * guarda em WebP — formato que a Busca do Google NÃO aceita como favicon
 * (aceita ICO, PNG, JPEG, GIF, BMP…). Sem um PNG, o Google ficou com o antigo.
 *
 * Um lugar só para aba, Google, notificação, manifest e Tela de Início: antes
 * cada um apontava para um arquivo, e a troca no painel só mudava a aba.
 */

type Variant = {
  size: number;
  /** Quanto do quadro a arte ocupa (1 = encosta na borda). */
  scale: number;
  /** Sem fundo, o iPhone pinta o transparente por conta própria e o Android corta errado. */
  background: string | null;
};

/** Lista fechada: tamanho livre na URL deixaria qualquer um gastar CPU do servidor. */
export const SITE_ICONS: Readonly<Record<string, Variant>> = {
  "96.png": { size: 96, scale: 1, background: null },
  "192.png": { size: 192, scale: 1, background: null },
  "512.png": { size: 512, scale: 1, background: null },
  "apple.png": { size: 180, scale: 0.88, background: "#000000" },
  // `maskable`: o Android recorta em círculo, e só os 80% do centro são garantidos.
  "maskable.png": { size: 512, scale: 0.78, background: "#000000" },
};

export async function renderSiteIcon(source: Uint8Array, variant: Variant): Promise<Buffer> {
  const { size, scale, background } = variant;
  const inner = Math.round(size * scale);
  const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
  // `contain`: arte que não é quadrada ganha margem, nunca é esticada nem cortada.
  const art = await sharp(source, { limitInputPixels: 25_000_000 })
    .resize(inner, inner, { fit: "contain", background: transparent })
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: background ?? transparent } })
    .composite([{ input: art, gravity: "centre" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}
