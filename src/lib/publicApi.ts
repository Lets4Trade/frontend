import { apiFetch } from "./apiFetch";
import { internalHeaders } from "./internalKey";

/**
 * Leitura PÚBLICA do backend a partir do servidor.
 *
 * Irmã do `serverApi.ts`, e separada dele de propósito: aquele reencaminha os
 * cookies da requisição e RECUSA a chamada quando não há nenhum — é o caminho
 * do painel e da conta, onde não haver sessão é o fim da linha. A vitrine é o
 * oposto: ela existe para quem ainda não tem conta, e mandar o cookie de sessão
 * numa leitura que não depende dele é vazar credencial sem ganho nenhum.
 *
 * Duas consequências de não mandar cookie, e as duas são desejáveis:
 *   - a resposta é a MESMA para todo mundo, então ela pode ser cacheada mais
 *     tarde sem risco de servir o conteúdo de uma pessoa a outra;
 *   - o backend não precisa de guard nesta rota (ver `StorefrontController`).
 *
 * FAIL SECURE como o irmão: qualquer imprevisto vira `null`. Quem chama decide
 * entre 404 e tela vazia; o que não acontece é a página inventar catálogo.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

/**
 * Teto por requisição. Sem ele um backend pendurado seguraria a renderização
 * inteira — o `fetch` do Node não tem timeout padrão, e esta é a chamada que
 * fica no caminho crítico da página mais visitada da loja.
 */
const TIMEOUT_MS = 4000;

/**
 * `/uploads/games/x.webp` → URL absoluta no BACKEND.
 *
 * A arte é servida pelo Nest (`app.use('/uploads', express.static(...))` no
 * `main.ts`), não pelo Next: um caminho relativo cairia em `localhost:3000` e
 * daria 404. O host sai do mesmo `NEXT_PUBLIC_API_URL` de todo o resto, com o
 * `/api/v1` retirado — `/uploads` fica fora do prefixo da API.
 *
 * É a mesma conversão que `features/admin/products/catalog.ts` faz para o
 * painel. Estão duplicadas porque aquela vive num módulo que o NAVEGADOR
 * importa (o card do painel é client component) e esta num módulo de servidor;
 * juntá-las arrastaria um dos dois para o lado errado da fronteira.
 */
export function backendAsset(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;

  const origin = API_URL.replace(/\/api\/v\d+$/, "");
  return `${origin}${path}`;
}

type PublicReadOptions = {
  /**
   * Segundos de cache para uma leitura que PODE ser cacheada.
   *
   * A ausência mantém o `no-store` do catálogo. Só passe um valor para
   * resposta idêntica a todo visitante e que não seja preço — hoje só a
   * tabela de níveis da fidelidade, que muda em deploy.
   */
  revalidate?: number;
  /**
   * Etiquetas do cache do Next, para a escrita do painel derrubar esta
   * resposta na hora (`revalidateTag`).
   *
   * É o que torna um `revalidate` longo aceitável em conteúdo editável: sem
   * elas, um TTL de uma hora significaria "o admin salva e espera até uma
   * hora para ver". Só tem efeito junto de `revalidate`.
   */
  tags?: string[];
};

/** "Não existe" (404 do backend) e "não consegui saber" são coisas diferentes. */
type PublicRead<T> =
  | { status: "ok"; data: T | null }
  | { status: "missing" }
  | { status: "failed"; reason: string };

/** Espera antes da segunda tentativa: atravessa a janela de 1 s do rate limit. */
const RETRY_DELAY_MS = 1100;

/**
 * GET público que devolve o `data` do envelope do backend
 * (`{ data, message, success }`), ou `null` em qualquer outro desfecho.
 *
 * `cache: "no-store"` por enquanto: o catálogo muda a cada mexida do admin no
 * painel, e servir preço velho é o único erro que esta página não pode cometer.
 * Quando o catálogo estabilizar, o caminho é um `revalidate` curto com
 * invalidação por tag na escrita do painel — não um TTL cego.
 */
export async function publicApiGet<T>(path: string, options?: PublicReadOptions): Promise<T | null> {
  const result = await readPublic<T>(path, options);
  return result.status === "ok" ? result.data : null;
}

/**
 * Como `publicApiGet`, mas `null` significa SÓ "o backend disse que não existe".
 * Falha (demora, 5xx, 429, rede) tenta mais uma vez e então LANÇA.
 *
 * Para leitura que decide um 404 (2026-12-29): com `null` para tudo, uma falha
 * passageira mostrava "não encontrado" num jogo que existe, e um 404 ainda diz
 * ao Google para tirar a página do índice.
 */
export async function publicApiGetOrThrow<T>(path: string, options?: PublicReadOptions): Promise<T | null> {
  let result = await readPublic<T>(path, options);
  if (result.status === "failed") {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    result = await readPublic<T>(path, options);
  }
  if (result.status === "failed") throw new Error(`API indisponível em ${path}: ${result.reason}`);
  return result.status === "ok" ? result.data : null;
}

async function readPublic<T>(path: string, options?: PublicReadOptions): Promise<PublicRead<T>> {
  if (API_URL === "") return { status: "failed", reason: "NEXT_PUBLIC_API_URL vazia" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await apiFetch(path, {
      method: "GET",
      headers: { accept: "application/json", ...internalHeaders() },
      ...(options?.revalidate
        ? {
            next: {
              revalidate: options.revalidate,
              ...(options.tags?.length ? { tags: options.tags } : {}),
            },
          }
        : { cache: "no-store" as const }),
      signal: controller.signal,
    });

    if (response.status === 404) return { status: "missing" };
    if (!response.ok) return failed(path, `HTTP ${response.status}`);

    const body: unknown = await response.json();
    const data =
      typeof body === "object" && body !== null
        ? ((body as { data?: unknown }).data ?? null)
        : null;

    return { status: "ok", data: data as T | null };
  } catch (error) {
    if (controller.signal.aborted) return failed(path, `sem resposta em ${TIMEOUT_MS} ms`);
    return failed(path, error instanceof Error ? error.message : "erro de rede");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Registra o motivo (antes a falha era muda). Diz se a chave interna EXISTE,
 * nunca o valor: sem ela o backend conta todos os visitantes como um IP só e
 * responde 429.
 */
function failed(path: string, reason: string): { status: "failed"; reason: string } {
  const key = process.env.INTERNAL_API_KEY ? "sim" : "NÃO";
  console.error(`[publicApi] ${path}: ${reason} (chave interna configurada: ${key})`);
  return { status: "failed", reason };
}
