/**
 * Junta o carrinho deste aparelho com o da conta (2026-12-21, pedido do
 * usuário: o carrinho do celular tem que aparecer no PC).
 *
 * Junção de TRÊS pontas, por linha (`id`): `base` é o carrinho da conta na
 * última sincronização deste aparelho; `local` é o deste aparelho agora;
 * `server` é o da conta agora. Comparar com a base diz QUEM mudou cada linha:
 * - mudou só de um lado → vale esse lado (inclusive remover);
 * - mudou dos dois → vale este aparelho (é o que a pessoa está vendo);
 * - linha nova de qualquer lado → entra.
 *
 * Sem a base, juntar seria só somar os dois — e um item tirado no PC voltaria
 * do celular na sincronização seguinte.
 */

type Line = { id: string };

/**
 * Forma comparável: sem campos vazios (o backend tira `null`/`""` das
 * respostas e o banco reordena as chaves do JSON) e com as chaves em ordem.
 */
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const field = (value as Record<string, unknown>)[key];
      if (field === null || field === undefined || field === "") continue;
      out[key] = normalize(field);
    }
    return out;
  }
  return value;
}

export function sameCart(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

export function mergeCarts<T extends Line>(base: readonly T[], local: readonly T[], server: readonly T[]): T[] {
  const byId = (lines: readonly T[]) => new Map(lines.map((line) => [line.id, line]));
  const baseBy = byId(base);
  const localBy = byId(local);
  const serverBy = byId(server);

  // Ordem: a deste aparelho, e as linhas que só a conta tem no fim.
  const ids = [...localBy.keys(), ...[...serverBy.keys()].filter((id) => !localBy.has(id))];

  return ids.flatMap((id) => {
    const before = baseBy.get(id);
    const mine = localBy.get(id);
    const theirs = serverBy.get(id);

    if (mine && theirs) return [before && sameCart(mine, before) ? theirs : mine];
    // Só aqui: nova aqui, ou a conta tirou (pagou / outro aparelho removeu)
    // uma linha que este aparelho não mexeu.
    if (mine) return before && sameCart(mine, before) ? [] : [mine];
    // Só na conta: nova lá, ou este aparelho tirou uma linha que lá não mudou.
    if (theirs) return before && sameCart(theirs, before) ? [] : [theirs];
    return [];
  });
}
