import { describe, expect, it } from "vitest";
import { mergeCarts, sameCart } from "./cartMerge";

const l = (id: string, quantity = 1, extra: Record<string, unknown> = {}) => ({ id, quantity, ...extra });

describe("mergeCarts (carrinho do aparelho × carrinho da conta)", () => {
  it("primeira vez logado: junta o carrinho de antes do login com o da conta", () => {
    expect(mergeCarts([], [l("a")], [l("b")])).toEqual([l("a"), l("b")]);
  });

  it("aparelho sem mudança recebe o da conta (item novo do celular aparece no PC)", () => {
    expect(mergeCarts([l("a")], [l("a")], [l("a"), l("b", 2)])).toEqual([l("a"), l("b", 2)]);
  });

  it("removido em outro aparelho (ou pago) some aqui, se aqui não mexeu", () => {
    expect(mergeCarts([l("a"), l("b")], [l("a"), l("b")], [l("b")])).toEqual([l("b")]);
  });

  it("removido aqui não volta da conta", () => {
    expect(mergeCarts([l("a"), l("b")], [l("b")], [l("a"), l("b")])).toEqual([l("b")]);
  });

  it("quantidade mudada de um lado só vale esse lado", () => {
    expect(mergeCarts([l("a", 1)], [l("a", 1)], [l("a", 3)])).toEqual([l("a", 3)]);
    expect(mergeCarts([l("a", 1)], [l("a", 5)], [l("a", 1)])).toEqual([l("a", 5)]);
  });

  it("mudou dos dois lados: vale este aparelho", () => {
    expect(mergeCarts([l("a", 1)], [l("a", 5)], [l("a", 3)])).toEqual([l("a", 5)]);
  });

  it("mudado aqui e removido na conta: fica (a pessoa acabou de mexer)", () => {
    expect(mergeCarts([l("a", 1)], [l("a", 2)], [])).toEqual([l("a", 2)]);
  });

  it("linhas novas dos dois lados entram, as daqui primeiro", () => {
    expect(mergeCarts([l("a")], [l("a"), l("c")], [l("a"), l("d")])).toEqual([l("a"), l("c"), l("d")]);
  });
});

describe("sameCart", () => {
  it("ignora ordem das chaves e campos vazios (o backend tira null e \"\")", () => {
    expect(sameCart([{ id: "a", quantity: 1, image: "" }], [{ quantity: 1, id: "a" }])).toBe(true);
    expect(sameCart([{ id: "a", selection: { b: 1, a: null } }], [{ selection: { b: 1 }, id: "a" }])).toBe(true);
    expect(sameCart([l("a", 1)], [l("a", 2)])).toBe(false);
  });
});
