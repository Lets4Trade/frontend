"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Socket } from "socket.io-client";
import { parsePresence, type SupportPresence } from "./presenceTypes";

/**
 * Atendentes online na aba aberta (2026-10-16) — o cabeçalho e o botão do chat
 * leem o MESMO estado, então nunca se contradizem.
 *
 * ── WebSocket no lugar da consulta por minuto (2026-12-23) ─────────────────
 * Cada aba visível consultava `/api/atendimento` a cada 60 s, e a Vercel cobra
 * por requisição. Agora a página começa com o que o servidor renderizou e
 * ESCUTA o canal público do backend (`/ws/presence`, `presence.gateway.ts`):
 * zero requisição na Vercel e a troca aparece na hora.
 *
 * Uma conexão por aba, seja qual for o número de componentes lendo:
 *  - abre `CONNECT_DELAY_MS` depois: não disputa rede com a abertura da página,
 *    e quem sai na hora nem conecta;
 *  - fecha `HIDDEN_CLOSE_MS` depois de a aba ir para o fundo, e reabre na volta
 *    (o servidor manda a lista atual ao conectar);
 *  - conexão recusada ou fora do ar = fica o último status conhecido.
 */

const CONNECT_DELAY_MS = 2_000;
/** Trocar de aba por um instante não derruba e refaz a conexão. */
const HIDDEN_CLOSE_MS = 60_000;
/**
 * Teto entre tentativas de reconexão. O padrão do socket.io é 5 s: com a API
 * fora, cada aba aberta insistiria 12 vezes por minuto, e todas voltariam
 * juntas em cima de um servidor que acabou de subir (2026-12-29).
 */
const RECONNECT_MAX_MS = 60_000;

const API_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? "").origin;
  } catch {
    return "";
  }
})();

let current: SupportPresence | null = null;
/** Já veio lista do socket: ela é mais nova que a do servidor (cache de 30 s). */
let live = false;
const listeners = new Set<() => void>();
let socket: Socket | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function emit(next: SupportPresence) {
  current = next;
  listeners.forEach((listener) => listener());
}

function schedule(action: () => void, ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    action();
  }, ms);
}

async function connect() {
  if (socket || API_ORIGIN === "") return;
  const { io } = await import("socket.io-client");
  // O import é assíncrono: a página pode ter mudado enquanto ele baixava.
  if (socket || listeners.size === 0 || document.visibilityState !== "visible") return;

  const created = io(`${API_ORIGIN}/ws/presence`, {
    transports: ["websocket"],
    // Conexão PRÓPRIA. Por padrão o socket.io junta os canais do mesmo host
    // numa conexão só, e o cookie é o do momento em que ela abriu: quem
    // entrasse na conta depois teria o chat pendurado numa conexão anônima.
    forceNew: true,
    reconnectionDelay: 2_000,
    reconnectionDelayMax: RECONNECT_MAX_MS,
  });
  socket = created;
  created.on("presenca", (raw: unknown) => {
    live = true;
    emit(parsePresence(raw));
  });
  created.on("disconnect", () => {
    live = false;
  });
}

function close() {
  live = false;
  if (!socket) return;
  const closing = socket;
  socket = null;
  closing.off();
  closing.disconnect();
}

function onVisibility() {
  if (document.visibilityState === "visible") schedule(() => void connect(), 0);
  else schedule(close, HIDDEN_CLOSE_MS);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    if (document.visibilityState === "visible") schedule(() => void connect(), CONNECT_DELAY_MS);
    document.addEventListener("visibilitychange", onVisibility);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    document.removeEventListener("visibilitychange", onVisibility);
    // Com folga: na troca de página o cabeçalho sai e volta em seguida.
    schedule(() => {
      if (listeners.size === 0) close();
    }, 1_000);
  };
}

const noSubscription = () => () => undefined;

/** `enabled: false` = só o status do servidor, sem conexão (painel, checkout). */
export function usePresence(initial: SupportPresence, enabled = true): SupportPresence {
  // Sem o socket, a renderização do servidor é a verdade mais nova.
  useEffect(() => {
    if (!live) emit(initial);
  }, [initial]);
  return useSyncExternalStore(
    enabled ? subscribe : noSubscription,
    () => current ?? initial,
    () => initial,
  );
}
