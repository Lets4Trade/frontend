import { describe, expect, it } from "vitest";
import {
  MAX_PRICE_CENTS,
  applyPercent,
  buildRowChanges,
  categoriesInScope,
  categoryWithChildren,
  parseMinUnitsInput,
  parseNameInput,
  changeRatio,
  formatPriceInput,
  groupRowsByCategory,
  parsePercent,
  parseDiscountInput,
  parsePriceInput,
  siblingCategory,
} from "./prices";

describe("parsePriceInput", () => {
  it.each([
    ["4,10", 410],
    ["4,1", 410],
    ["4", 400],
    ["R$ 4,10", 410],
    ["1.234,56", 123456],
    ["4.10", 410],
    ["1.234", 123400],
    ["99.999,99", 9999999],
    ["0,29", 29],
    [" 15.936,00 ", 1593600],
    // Até 4 casas em reais (2026-11-09).
    ["0,035", 3.5],
    ["4,105", 410.5],
    ["0.035", 3.5],
    ["0,0035", 0.35],
  ])("%s → %i centavos", (raw, cents) => {
    expect(parsePriceInput(raw)).toBe(cents);
  });

  it("0 é grátis (2026-11-11)", () => {
    expect(parsePriceInput("0")).toBe(0);
    expect(parsePriceInput("0,00")).toBe(0);
  });

  it.each(["", "abc", "4,10555", "-4", "4,,1", "20000000,01"])("%s é inválido", (raw) => {
    expect(parsePriceInput(raw)).toBeNull();
  });

  it("volta ao que formatPriceInput escreve", () => {
    for (const cents of [1, 29, 410, 123456, 1593600]) {
      expect(parsePriceInput(formatPriceInput(cents))).toBe(cents);
    }
  });
});

describe("applyPercent / parsePercent", () => {
  it("aplica sobre o preço atual e arredonda ao centavo", () => {
    expect(applyPercent(390, 5)).toBe(410); // 409,5 → 410
    expect(applyPercent(3500, 5)).toBe(3675);
    expect(applyPercent(1000, -2.5)).toBe(975);
  });

  it("recusa resultado fora da faixa", () => {
    expect(applyPercent(1, -99)).toBeNull();
    expect(applyPercent(1_900_000_000, 50)).toBeNull();
    // Acima dos antigos R$ 100 mil já é aceito (teto de 2026-10-15).
    expect(applyPercent(9_000_000, 50)).toBe(13_500_000);
  });

  it.each([
    ["5", 5],
    ["+5", 5],
    ["-2,5", -2.5],
    ["5%", 5],
  ])("%s → %d", (raw, value) => {
    expect(parsePercent(raw)).toBe(value);
  });

  it.each(["", "abc", "-100", "2000"])("%s é inválido", (raw) => {
    expect(parsePercent(raw)).toBeNull();
  });
});

describe("buildRowChanges — Consulte aqui (2026-12-07)", () => {
  const rows = [
    { id: "a", priceCents: 100, name: "A" },
    { id: "b", priceCents: 200, name: "B", consultOnly: true },
  ];
  const empty = { price: {}, name: {}, category: {} };

  it("o WhatsApp só vira alteração quando difere do gravado", () => {
    const { changes } = buildRowChanges(rows, { ...empty, consult: { a: true, b: true } });
    expect(changes).toEqual([{ id: "a", expectedPriceCents: 100, consultOnly: true }]);
  });

  it("voltar a ter preço", () => {
    const { changes } = buildRowChanges(rows, { ...empty, consult: { b: false } });
    expect(changes).toEqual([{ id: "b", expectedPriceCents: 200, consultOnly: false }]);
  });
});

describe("buildRowChanges — ocultar e excluir (2026-11-17)", () => {
  const rows = [
    { id: "a", priceCents: 100, name: "A" },
    { id: "b", priceCents: 200, name: "B", hidden: true },
    { id: "c", priceCents: 300, name: "C" },
  ];
  const empty = { price: {}, name: {}, category: {} };

  it("o olho só vira alteração quando difere do gravado", () => {
    const { changes } = buildRowChanges(rows, { ...empty, hidden: { a: true, b: true } });
    expect(changes).toEqual([{ id: "a", expectedPriceCents: 100, hidden: true }]);
  });

  it("mostrar de novo um oculto", () => {
    const { changes } = buildRowChanges(rows, { ...empty, hidden: { b: false } });
    expect(changes).toEqual([{ id: "b", expectedPriceCents: 200, hidden: false }]);
  });

  it("excluir vence o resto da linha, inclusive preço inválido", () => {
    const { changes, invalid } = buildRowChanges(rows, {
      ...empty,
      price: { c: "abc" },
      name: { c: "Novo" },
      remove: { c: true },
    });
    expect(invalid).toEqual([]);
    expect(changes).toEqual([{ id: "c", expectedPriceCents: 300, remove: true }]);
  });
});

describe("buildRowChanges", () => {
  const rows = [
    { id: "a", priceCents: 390, name: "1K Chaos", categoryId: "moedas" },
    { id: "b", priceCents: 3500, name: "Divine", categoryId: null },
    { id: "c", priceCents: 2490, name: "Exalted" },
  ];
  const none = { price: {}, name: {}, category: {} };

  it("só manda o que mudou, com o preço lido", () => {
    const { changes, invalid } = buildRowChanges(rows, { ...none, price: { a: "4,10", b: "35,00", c: "24,90" } });
    expect(changes).toEqual([{ id: "a", priceCents: 410, expectedPriceCents: 390 }]);
    expect(invalid).toEqual([]);
  });

  it("aponta os inválidos (preço e nome)", () => {
    expect(buildRowChanges(rows, { ...none, price: { a: "4,1x", b: "36" }, name: { c: " x " } })).toEqual({
      changes: [{ id: "b", priceCents: 3600, expectedPriceCents: 3500 }],
      invalid: ["a", "c"],
    });
  });

  it("nome: aparado, com o lido; igual ao gravado não conta", () => {
    const { changes } = buildRowChanges(rows, { ...none, name: { a: "  1K Chaos Orb ", b: "Divine " } });
    expect(changes).toEqual([{ id: "a", expectedPriceCents: 390, name: "1K Chaos Orb", expectedName: "1K Chaos" }]);
  });

  it('categoria: troca, tira ("") e ausente na API antiga conta como sem categoria', () => {
    const { changes } = buildRowChanges(rows, { ...none, category: { a: "", b: "moedas", c: "" } });
    expect(changes).toEqual([
      { id: "a", expectedPriceCents: 390, categoryId: null, expectedCategoryId: "moedas" },
      { id: "b", expectedPriceCents: 3500, categoryId: "moedas", expectedCategoryId: null },
    ]);
  });

  it("preço, nome e categoria da mesma linha vão juntos", () => {
    const { changes } = buildRowChanges(rows, { price: { b: "40" }, name: { b: "Divine Orb" }, category: { b: "moedas" } });
    expect(changes).toEqual([
      {
        id: "b",
        expectedPriceCents: 3500,
        priceCents: 4000,
        name: "Divine Orb",
        expectedName: "Divine",
        categoryId: "moedas",
        expectedCategoryId: null,
      },
    ]);
  });
});

it("parseNameInput", () => {
  expect(parseNameInput("  ab ")).toBe("ab");
  expect(parseNameInput(" a ")).toBeNull();
  expect(parseNameInput("x".repeat(161))).toBeNull();
});

describe("categorias da tabela", () => {
  const categories = [
    { id: "g", label: "Global" },
    { id: "g-sub", label: "Sub", parentId: "g" },
    { id: "hc", label: "HC", serverId: "srv-hc", tabId: "t1" },
    { id: "outra-aba", label: "Outra", tabId: "t2" },
  ];

  it("escopo: globais + as do servidor e da aba", () => {
    expect(categoriesInScope(categories, "t1", "srv-hc").map((c) => c.id)).toEqual(["g", "g-sub", "hc"]);
    expect(categoriesInScope(categories, "t1", "srv-sc").map((c) => c.id)).toEqual(["g", "g-sub"]);
    expect(categoriesInScope(categories, "t1", null).map((c) => c.id)).toEqual(["g", "g-sub"]);
    // Filtro com "Todos os servidores": todas as da aba.
    expect(categoriesInScope(categories, "t1", null, true).map((c) => c.id)).toEqual(["g", "g-sub", "hc"]);
  });

  it("filtrar a categoria pega as subcategorias", () => {
    expect([...categoryWithChildren(categories, "g")]).toEqual(["g", "g-sub"]);
    expect([...categoryWithChildren(categories, "g-sub")]).toEqual(["g-sub"]);
  });
});

it("changeRatio", () => {
  expect(changeRatio(1000, 1500)).toBe(0.5);
  expect(changeRatio(0, 10)).toBe(0);
});

describe("teto de preço (2026-10-15)", () => {
  it("é o técnico de R$ 20 mi, não mais R$ 100 mil", () => {
    expect(MAX_PRICE_CENTS).toBe(2_000_000_000);
  });
});

describe("groupRowsByCategory (2026-11-19)", () => {
  const categories = [
    { id: "weapons", label: "Armas" },
    { id: "rifles", label: "Rifles", parentId: "weapons" },
    { id: "ammo", label: "Munição" },
  ];
  const servers = new Map([
    ["s1", "Brasil"],
    ["s2", "EUA"],
  ]);

  it("segue a ordem da árvore, mantém a ordem da loja no grupo e põe Sem categoria por último", () => {
    const rows = [
      { id: "a", categoryId: null },
      { id: "b", categoryId: "ammo" },
      { id: "c", categoryId: "rifles" },
      { id: "d", categoryId: "ammo" },
      { id: "e", categoryId: "weapons" },
    ];
    const groups = groupRowsByCategory(rows, categories, servers);
    expect(groups.map((group) => [group.label, group.rows.map((row) => row.id)])).toEqual([
      ["Armas", ["e"]],
      ["Armas › Rifles", ["c"]],
      ["Munição", ["b", "d"]],
      ["Sem categoria", ["a"]],
    ]);
  });

  it("categoria que sumiu do jogo vira um grupo próprio antes de Sem categoria", () => {
    const groups = groupRowsByCategory(
      [{ categoryId: undefined }, { categoryId: "gone" }],
      categories,
      servers,
    );
    expect(groups.map((group) => group.label)).toEqual(["Categoria removida", "Sem categoria"]);
  });

  it("rótulo repetido (uma categoria por servidor) ganha o servidor", () => {
    const groups = groupRowsByCategory(
      [{ categoryId: "x1" }, { categoryId: "x2" }, { categoryId: "y" }],
      [
        { id: "x1", label: "Armas", serverId: "s1" },
        { id: "x2", label: "Armas", serverId: "s2" },
        { id: "y", label: "Ouro", serverId: "s1" },
      ],
      servers,
    );
    expect(groups.map((group) => group.label)).toEqual(["Armas · Brasil", "Armas · EUA", "Ouro"]);
  });
});

describe("quantidade mínima (2026-11-26)", () => {
  it.each([
    ["100", 100],
    [" 25 ", 25],
    ["1.000", 1000],
    ["", 1],
    ["1", 1],
    ["1000000", 1_000_000],
  ])("%j → %s", (raw, expected) => {
    expect(parseMinUnitsInput(raw)).toBe(expected);
  });

  it.each(["0", "-5", "2,5", "abc", "1000001"])("%j é inválido", (raw) => {
    expect(parseMinUnitsInput(raw)).toBeNull();
  });

  const rows = [
    { id: "a", priceCents: 100, name: "A" },
    { id: "b", priceCents: 200, name: "B", minUnits: 50 },
  ];
  const empty = { price: {}, name: {}, category: {} };

  it("só a mínima já é alteração, com a lida como trava (ausente = 1)", () => {
    const { changes, invalid } = buildRowChanges(rows, { ...empty, minUnits: { a: "100", b: "" } });
    expect(invalid).toEqual([]);
    expect(changes).toEqual([
      { id: "a", expectedPriceCents: 100, minUnits: 100, expectedMinUnits: 1 },
      { id: "b", expectedPriceCents: 200, minUnits: 1, expectedMinUnits: 50 },
    ]);
  });

  it("igual à gravada não muda; inválida bloqueia a linha", () => {
    const { changes, invalid } = buildRowChanges(rows, { ...empty, minUnits: { a: "1", b: "0" } });
    expect(changes).toEqual([]);
    expect(invalid).toEqual(["b"]);
  });
});

describe("troca de servidor (2026-11-30)", () => {
  const categories = [
    { id: "g", label: "Global", serverId: null, tabId: null },
    { id: "m1", label: "Moedas", serverId: "s1", tabId: "t1" },
    { id: "m2", label: "moedas ", serverId: "s2", tabId: "t1" },
    { id: "r1", label: "Raras", parentId: "m1", serverId: "s1", tabId: "t1" },
    { id: "r2", label: "Raras", parentId: "m2", serverId: "s2", tabId: "t1" },
    { id: "m2-t2", label: "Moedas", serverId: "s2", tabId: "t2" },
    { id: "x1", label: "Só no 1", serverId: "s1", tabId: "t1" },
  ];

  it("siblingCategory: irmã por nome (e pai), global fica, sem irmã = vazio", () => {
    expect(siblingCategory(categories, "m1", "s2")).toBe("m2");
    expect(siblingCategory(categories, "r1", "s2")).toBe("r2");
    expect(siblingCategory(categories, "g", "s2")).toBe("g");
    expect(siblingCategory(categories, "m1", "s1")).toBe("m1");
    expect(siblingCategory(categories, "x1", "s2")).toBe("");
    expect(siblingCategory(categories, null, "s2")).toBe("");
  });

  it("buildRowChanges: servidor trocado vai com o lido; o mesmo não vai", () => {
    const rows = [
      { id: "a", priceCents: 100, name: "A", serverId: "s1" },
      { id: "b", priceCents: 100, name: "B", serverId: "s1" },
    ];
    const { changes } = buildRowChanges(rows, { price: {}, name: {}, category: {}, server: { a: "s2", b: "s1" } });
    expect(changes).toEqual([{ id: "a", expectedPriceCents: 100, serverId: "s2", expectedServerId: "s1" }]);
  });
});

describe("desconto do pacote (2026-11-30)", () => {
  it("parseDiscountInput: vazio = 0, aceita %, recusa fração e acima de 90", () => {
    expect(parseDiscountInput("")).toBe(0);
    expect(parseDiscountInput("5")).toBe(5);
    expect(parseDiscountInput(" 10% ")).toBe(10);
    expect(parseDiscountInput("90")).toBe(90);
    expect(parseDiscountInput("91")).toBeNull();
    expect(parseDiscountInput("2,5")).toBeNull();
    expect(parseDiscountInput("abc")).toBeNull();
  });

  it("buildRowChanges: desconto trocado vai com o lido; o mesmo não vai; inválido bloqueia", () => {
    const rows = [
      { id: "a", priceCents: 100, name: "A" },
      { id: "b", priceCents: 100, name: "B", discountPercent: 5 },
      { id: "c", priceCents: 100, name: "C", discountPercent: 5 },
      { id: "d", priceCents: 100, name: "D" },
    ];
    const { changes, invalid } = buildRowChanges(rows, {
      price: {},
      name: {},
      category: {},
      discount: { a: "10", b: "", c: "5", d: "95" },
    });
    expect(changes).toEqual([
      { id: "a", expectedPriceCents: 100, discountPercent: 10, expectedDiscountPercent: 0 },
      { id: "b", expectedPriceCents: 100, discountPercent: 0, expectedDiscountPercent: 5 },
    ]);
    expect(invalid).toEqual(["d"]);
  });
});
