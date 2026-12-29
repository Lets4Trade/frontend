/**
 * Caminho do SERVIDOR do Next até o backend (2026-12-29).
 *
 * ── Por que existe ─────────────────────────────────────────────────────────
 * A Vercel perdia a conexão com a VPS por alguns minutos (`ConnectTimeoutError`
 * na 443) enquanto a API respondia normalmente para o resto da internet. Com um
 * túnel da Cloudflare é a VPS que abre a conexão, de dentro para fora, e este
 * trecho deixa de depender da porta de entrada.
 *
 * O endereço do túnel de produção está AQUI, e não só na variável, para ligar e
 * trocar sem mexer no painel da Vercel. Não é segredo: sem a `INTERNAL_API_KEY`
 * o backend recusa (`tunnel-guard.ts`). `API_TUNNEL_URL` vence, e VAZIA desliga.
 * Só no servidor: o navegador continua falando com o endereço público.
 *
 * ── Reserva ───────────────────────────────────────────────────────────────
 * Túnel inacessível cai no endereço direto, para a Cloudflare não virar um novo
 * ponto único de falha:
 *  - LEITURA (GET): em qualquer falha de rede ou erro de gateway;
 *  - ESCRITA: só quando é CERTO que não chegou ao backend (não conectou, túnel
 *    desligado, recusa da porta do túnel). Na dúvida o erro sobe: repetir
 *    poderia criar dois pedidos.
 * O prazo é o `signal` de quem chama e vale para as duas tentativas somadas.
 */

const DIRECT_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";
/** API de produção → túnel dela. Outra API (local, testes) não tem túnel. */
const TUNNELS: Record<string, string> = {
  "https://api.lets4trade.com.br/api/v1": "https://origem.lets4trade.com.br/api/v1",
};
const TUNNEL_URL =
  typeof window === "undefined" ? (process.env.API_TUNNEL_URL ?? TUNNELS[DIRECT_URL] ?? "").replace(/\/$/, "") : "";

/** Marca do backend: "pelo túnel sem a chave certa" (`tunnel-guard.ts`). */
const DENIED_HEADER = "x-tunnel-denied";

/** A conexão nem abriu: o backend não viu a requisição. */
const NOT_CONNECTED = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** Uma linha por minuto basta para diagnosticar sem encher o log numa queda. */
const LOG_EVERY_MS = 60_000;
let loggedAt = 0;

/** Há backend configurado? */
export const API_CONFIGURED = DIRECT_URL !== "";

export async function apiFetch(path: string, init: RequestInit): Promise<Response> {
  const direct = () => fetch(`${DIRECT_URL}${path}`, init);
  if (TUNNEL_URL === "") return direct();

  const isRead = (init.method ?? "GET").toUpperCase() === "GET";
  let response: Response;
  try {
    response = await fetch(`${TUNNEL_URL}${path}`, init);
  } catch (error) {
    // Prazo de quem chamou acabou: não há tempo para uma segunda tentativa.
    if (init.signal?.aborted) throw error;
    const code = errorCode(error);
    if (!isRead && !NOT_CONNECTED.has(code)) throw error;
    warn(code || "falha de rede");
    return direct();
  }

  const reason = unreachable(response, isRead);
  if (!reason) return response;
  warn(reason);
  // Corpo da resposta descartada: sem isto a conexão fica presa até o GC.
  await response.body?.cancel().catch(() => undefined);
  return direct();
}

/** Motivo para usar o endereço direto, ou `null` se a resposta é do backend. */
function unreachable(response: Response, isRead: boolean): string | null {
  // As três primeiras são respostas dadas ANTES do backend processar.
  if (response.headers.has(DENIED_HEADER)) return "chave interna recusada (INTERNAL_API_KEY diferente nos dois lados?)";
  if (response.headers.has("cf-mitigated")) return "bloqueado por uma regra da Cloudflare";
  if (response.status === 530) return "túnel desligado (530)";
  const gateway = response.status === 502 || response.status === 504 || (response.status >= 520 && response.status < 530);
  return isRead && gateway ? `HTTP ${response.status}` : null;
}

function errorCode(error: unknown): string {
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" ? cause.code : "";
}

/** Só o motivo: a requisição carrega o cookie de sessão e não vai para o log. */
function warn(reason: string) {
  const now = Date.now();
  if (now - loggedAt < LOG_EVERY_MS) return;
  loggedAt = now;
  console.error(`[apiFetch] túnel não usado, indo pelo endereço direto: ${reason}`);
}
