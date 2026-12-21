"use client";

import { useEffect } from "react";
import { fetchWithSession } from "@/lib/browserSession";
import { mergeCarts, sameCart } from "./cartMerge";
import { useCart, type CartItem } from "./store";

/**
 * Carrinho da conta: o mesmo no celular e no PC (2026-12-21, pedido do usuário).
 *
 * O carrinho continua morando no `localStorage` (ver `store.ts`): quem não
 * entrou na conta compra igual. Logado, este módulo sincroniza com
 * `GET/PUT /cart` do backend:
 * - ao abrir o site e ao voltar para a aba → busca a conta e junta
 *   (`mergeCarts`, junção de três pontas com a última versão sincronizada);
 * - a cada mudança no carrinho (agrupadas em 800 ms) → grava, dizendo a versão
 *   vista; se outro aparelho gravou antes, junta e grava de novo.
 * Pagamento confirmado tira as linhas pagas da conta no próprio backend.
 *
 * Primeira vez logado neste navegador: o carrinho montado antes de entrar SE
 * JUNTA ao da conta. Outra conta entrou no mesmo navegador: o carrinho passa a
 * ser o dela (o da conta anterior não vaza para esta).
 *
 * Falha de rede / sessão caída: nada muda, o carrinho local segue valendo e a
 * próxima abertura tenta de novo.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";
const SYNC_KEY = "l4t:cart-sync";
const PUSH_DELAY_MS = 800;
const MAX_ROUNDS = 3;
const HEADERS = { "content-type": "application/json", accept: "application/json", "x-pt-surface": "client" };

type SyncState = { owner: string; version: number; base: CartItem[] };
type AccountCart = { owner?: string; items: CartItem[]; version: number };

function readSync(): SyncState | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SYNC_KEY) ?? "null") as Partial<SyncState> | null;
    return parsed && typeof parsed.owner === "string" && typeof parsed.version === "number" && Array.isArray(parsed.base)
      ? (parsed as SyncState)
      : null;
  } catch {
    return null;
  }
}

function writeSync(state: SyncState) {
  try {
    window.localStorage.setItem(SYNC_KEY, JSON.stringify(state));
  } catch {
    // sem armazenamento: a próxima abertura junta de novo, sem perder nada
  }
}

/** Cookie-dica sem segredo (o mesmo do chat): evita chamar a API deslogado. */
function looksLoggedIn() {
  return /(?:^|;\s*)pt_authed_client=/.test(document.cookie);
}

async function fetchAccountCart(): Promise<AccountCart | null> {
  if (API_URL === "") return null;
  try {
    const response = await fetchWithSession(`${API_URL}/cart`, { headers: HEADERS, cache: "no-store" });
    if (!response.ok) return null;
    const data = ((await response.json()) as { data?: Partial<AccountCart> }).data;
    if (!data || typeof data.version !== "number") return null;
    return { owner: data.owner, version: data.version, items: Array.isArray(data.items) ? data.items : [] };
  } catch {
    return null;
  }
}

type SaveResult = { ok: true; version: number } | { ok: false; items: CartItem[]; version: number };

async function saveAccountCart(items: CartItem[], baseVersion: number): Promise<SaveResult | null> {
  try {
    const body = JSON.stringify({ items, baseVersion });
    const response = await fetchWithSession(`${API_URL}/cart`, {
      method: "PUT",
      headers: HEADERS,
      body,
      // Termina mesmo com a página fechando ("COMPRE AQUI" troca de página na
      // hora). O navegador limita keepalive a 64 KB; acima disso, vai normal.
      keepalive: body.length < 60_000,
    });
    if (!response.ok) return null;
    const data = ((await response.json()) as { data?: Record<string, unknown> }).data;
    if (!data || typeof data.version !== "number") return null;
    return data.ok
      ? { ok: true, version: data.version }
      : { ok: false, version: data.version, items: Array.isArray(data.items) ? (data.items as CartItem[]) : [] };
  } catch {
    return null;
  }
}

/** Troca as linhas do carrinho sem que isso conte como mudança a gravar. */
let applying = false;
function applyItems(items: CartItem[]) {
  applying = true;
  try {
    useCart.setState({ items });
  } finally {
    applying = false;
  }
}

/**
 * Junta `server` com este aparelho e grava o resultado, repetindo se outro
 * aparelho gravar no meio.
 */
async function reconcile(owner: string, server: { items: CartItem[]; version: number }) {
  let current = server;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const sync = readSync();
    const local = useCart.getState().items;
    // Nunca sincronizado aqui → base vazia: o carrinho de antes do login se
    // junta ao da conta. Outra conta → base = local: "nada mudou aqui", e a
    // conta nova prevalece.
    const base = sync?.owner === owner ? sync.base : sync ? local : [];
    const merged = mergeCarts(base, local, current.items);

    if (!sameCart(merged, local)) applyItems(merged);
    if (sameCart(merged, current.items)) {
      writeSync({ owner, version: current.version, base: current.items });
      return;
    }

    const saved = await saveAccountCart(merged, current.version);
    if (!saved) {
      // Não gravou (rede/sessão): a base fica a anterior, e a próxima vez junta.
      if (sync?.owner !== owner) writeSync({ owner, version: current.version, base: current.items });
      return;
    }
    if (saved.ok) {
      writeSync({ owner, version: saved.version, base: merged });
      return;
    }
    current = saved;
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Uma sincronização por vez; pedidos no meio viram UMA rodada a mais. */
function runExclusive(task: () => Promise<void>) {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await task();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Busca o carrinho da conta e junta com o deste aparelho. */
export function pullAccountCart() {
  if (!looksLoggedIn()) return Promise.resolve();
  return runExclusive(async () => {
    const server = await fetchAccountCart();
    if (server?.owner) await reconcile(server.owner, server);
  });
}

/** Grava a mudança local; sem sincronização anterior, faz a junção completa. */
export function pushAccountCart() {
  if (!looksLoggedIn()) return Promise.resolve();
  return runExclusive(async () => {
    const sync = readSync();
    const local = useCart.getState().items;
    if (!sync) {
      const server = await fetchAccountCart();
      if (server?.owner) await reconcile(server.owner, server);
      return;
    }
    if (sameCart(local, sync.base)) return;
    const saved = await saveAccountCart(local, sync.version);
    if (!saved) return;
    if (saved.ok) writeSync({ ...sync, version: saved.version, base: local });
    else await reconcile(sync.owner, saved);
  });
}

/**
 * Montado uma vez no layout da loja. Só depois de o carrinho ser lido do
 * armazenamento (antes disso o "local" seria vazio e a junção apagaria linhas).
 */
export function useAccountCartSync() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;

    const start = () => {
      void pullAccountCart();
      unsubscribe = useCart.subscribe((state, previous) => {
        if (applying || state.items === previous.items) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
          void pushAccountCart();
        }, PUSH_DELAY_MS);
      });
    };

    // Mudança ainda na espera quando a página some (troca de página, aba
    // fechada, app em segundo plano no celular): grava já.
    const flush = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      void pushAccountCart();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void pullAccountCart();
      else flush();
    };

    if (useCart.persist.hasHydrated()) start();
    const offHydration = useCart.persist.onFinishHydration(() => {
      if (!unsubscribe) start();
    });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", flush);

    return () => {
      window.removeEventListener("pagehide", flush);
      clearTimeout(timer);
      unsubscribe?.();
      offHydration();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}

/** Componente sem tela para o layout raiz (server component não usa hook). */
export function AccountCartSync() {
  useAccountCartSync();
  return null;
}
