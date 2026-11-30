/**
 * Imagens que NÃO passam pelo otimizador da Vercel (2026-11-30).
 *
 * Na Vercel cada variante nova (imagem × largura × qualidade) do `next/image`
 * é uma "transformação" cobrada, e o projeto estourou a cota. Estas aqui não
 * ganham nada com o otimizador e vão direto da origem:
 *
 *  - AVATAR enviado por nós (`/uploads/avatars/…`): o backend já grava
 *    quadrado de 256px em WebP q82 — é do tamanho de que a tela precisa.
 *  - Foto de perfil de login social / Discord: o próprio provedor serve
 *    pequena e otimizada (Google, Instagram, Discord).
 *  - `blob:`/`data:`: prévia local de upload, o otimizador nem consegue ler.
 *
 * Imagem grande (arte de produto, banner, PNG de `public/`) continua
 * otimizada: servida crua pesaria na loja, principalmente no celular.
 */
const AVATAR_HOSTS = /(^|\.)(googleusercontent\.com|cdninstagram\.com|discordapp\.com|discordapp\.net)$/i;

export function skipOptimizer(src: string | null | undefined): boolean {
  if (!src) return false;
  if (src.startsWith("blob:") || src.startsWith("data:")) return true;
  if (src.includes("/uploads/avatars/")) return true;
  try {
    return AVATAR_HOSTS.test(new URL(src).hostname);
  } catch {
    // Caminho relativo (`/images/...`): é do `public/`, segue otimizado.
    return false;
  }
}
