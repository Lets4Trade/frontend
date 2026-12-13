/**
 * Pagamentos em aberto e as linhas do carrinho que cada um cobre (2026-12-13).
 *
 * ── Por que existe ────────────────────────────────────────────────────────
 * Até aqui, gerar o PIX (ou mandar o cartão para o banco) esvaziava o
 * carrinho na hora. Quem abria o PIX, não pagava e voltava para pôr mais um
 * item encontrava o carrinho vazio. Pedido do usuário: o carrinho fica até a
 * pessoa PAGAR ou ela mesma tirar os itens.
 *
 * Então o checkout só anota aqui "o pagamento X cobre estas linhas, nestas
 * quantidades". Quando X é confirmado (na tela do pagamento ou numa consulta
 * ao abrir o site), SÓ essas quantidades saem do carrinho — o que a pessoa
 * adicionou depois continua lá. Pagamento que expirou ou falhou é esquecido e
 * o carrinho fica como está.
 *
 * `localStorage` (e não `sessionStorage`): o PIX costuma ser pago no app do
 * banco e a pessoa volta ao site depois, às vezes em outra aba.
 */

const KEY = "l4t:open-payments";
/** Depois do vencimento, ainda confere por um tempo (PIX pago no último minuto). */
const KEEP_AFTER_EXPIRY_MS = 6 * 60 * 60_000;
const MAX_RECORDS = 10;

export type PaidLine = { id: string; quantity: number };
export type OpenPayment = { id: string; expiresAt: string; lines: PaidLine[] };

function read(): OpenPayment[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter(isOpenPayment) : [];
  } catch {
    return [];
  }
}

function write(records: OpenPayment[]) {
  try {
    if (records.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(records.slice(-MAX_RECORDS)));
  } catch {
    // sem armazenamento: o carrinho só não é limpo sozinho depois do pagamento
  }
}

function isOpenPayment(value: unknown): value is OpenPayment {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<OpenPayment>;
  return (
    typeof record.id === "string" &&
    typeof record.expiresAt === "string" &&
    Array.isArray(record.lines) &&
    record.lines.every((line) => typeof line?.id === "string" && typeof line?.quantity === "number")
  );
}

/** Pagamentos ainda a conferir; os vencidos há muito tempo saem sem consulta. */
export function readOpenPayments(now = Date.now()): OpenPayment[] {
  const records = read();
  const alive = records.filter((record) => {
    const expires = Date.parse(record.expiresAt);
    return !Number.isFinite(expires) || expires + KEEP_AFTER_EXPIRY_MS > now;
  });
  if (alive.length !== records.length) write(alive);
  return alive;
}

export function rememberOpenPayment(record: OpenPayment) {
  write([...read().filter((item) => item.id !== record.id), record]);
}

export function forgetOpenPayment(id: string) {
  write(read().filter((item) => item.id !== id));
}

/**
 * O carrinho depois de um pagamento confirmado: tira as quantidades pagas de
 * cada linha (a linha some se não sobrar nada). Linha que não está mais no
 * carrinho é ignorada.
 */
export function withoutPaidLines<T extends { id: string; quantity: number }>(items: T[], paid: PaidLine[]): T[] {
  const paidBy = new Map<string, number>();
  for (const line of paid) paidBy.set(line.id, (paidBy.get(line.id) ?? 0) + line.quantity);
  return items.flatMap((item) => {
    const paidQuantity = paidBy.get(item.id);
    if (paidQuantity === undefined) return [item];
    const left = item.quantity - paidQuantity;
    return left > 0 ? [{ ...item, quantity: left }] : [];
  });
}
