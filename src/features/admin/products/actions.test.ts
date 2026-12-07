// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionRole } from "@/features/auth/session";
import { apiDelete, apiPatchFormData, apiPost, apiPostFormData, apiPut } from "@/lib/serverApi";
import { revalidatePath } from "next/cache";
import { apiFail, apiOk, bigImage, formEntries, smallImage } from "@/test/actionFixtures";
import {
  createProductAction,
  deleteProductAction,
  reactivateProductAction,
  saveProductOrderAction,
  duplicateProductsAction,
  saveProductPricesAction,
  updateProductAction,
} from "./actions";

vi.mock("@/features/auth/session", () => ({ getSessionRole: vi.fn() }));
vi.mock("@/lib/serverApi", () => ({
  apiDelete: vi.fn(),
  apiPatchFormData: vi.fn(),
  apiPost: vi.fn(),
  apiPostFormData: vi.fn(),
  apiPut: vi.fn(),
}));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), revalidatePath: vi.fn() }));

const role = vi.mocked(getSessionRole);
const post = vi.mocked(apiPostFormData);
const patch = vi.mocked(apiPatchFormData);
const del = vi.mocked(apiDelete);
const put = vi.mocked(apiPut);
const postJson = vi.mocked(apiPost);

const CREATED = apiOk({ name: "500M Divine", game: { name: "Path of Exile 2" } });

function productForm(extra: Record<string, string | File> = {}): FormData {
  const form = new FormData();
  form.set("gameId", "game1");
  form.set("name", " 500M Divine ");
  form.set("priceCents", "5000");
  form.set("platform", "STEAM");
  form.set("tabId", "tab1");
  form.set("serverId", "srv1");
  form.set("categoryId", "");
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  role.mockResolvedValue("ADMIN");
  post.mockResolvedValue(CREATED);
  patch.mockResolvedValue(CREATED);
  del.mockResolvedValue(apiOk({ id: "p1" }));
  put.mockResolvedValue(apiOk({ count: 2 }));
  postJson.mockResolvedValue(apiOk({ id: "p1" }));
});

describe("createProductAction", () => {
  it("sem sessão → unauthenticated, sem API", async () => {
    role.mockResolvedValue(null);
    expect(await createProductAction(productForm())).toEqual({ ok: false, reason: "unauthenticated" });
    expect(post).not.toHaveBeenCalled();
  });

  it("não-ADMIN → forbidden, sem API", async () => {
    role.mockResolvedValue("USER");
    expect(await createProductAction(productForm())).toEqual({ ok: false, reason: "forbidden" });
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ["sem jogo", { gameId: "" }],
    ["nome curto", { name: "x" }],
    // Preço 0 passa daqui (2026-11-09): só vale em aba Serviço, e quem sabe a aba é o backend.
    ["preço negativo", { priceCents: "-1" }],
    // Até 2 casas em centavos (R$ 0,105 = 10.5); 3 casas é inválido.
    ["preço com 3 casas em centavos", { priceCents: "10.555" }],
    ["preço acima do teto", { priceCents: "2000000001" }],
    ["preço não numérico", { priceCents: "abc" }],
    ["sem aba", { tabId: "" }],
    ["aba com cara de caminho", { tabId: "../x" }],
    ["pricing que não é JSON", { pricing: "{" }],
    ["pricing fora do schema", { pricing: JSON.stringify({ mode: "QUANTITY", min: 5, max: 1 }) }],
    ["pricing gigante", { pricing: "x".repeat(20_001) }],
  ])("input inválido (%s) → invalid, sem API", async (_l, extra) => {
    expect(await createProductAction(productForm(extra))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(post).not.toHaveBeenCalled();
  });

  it("imagem acima de 5 MB é recusada", async () => {
    expect(await createProductAction(productForm({ image: bigImage() }))).toEqual({
      ok: false,
      reason: "invalid",
      message: "A imagem precisa ter no máximo 5 MB.",
    });
    expect(post).not.toHaveBeenCalled();
  });

  it("caminho feliz: só campos do CreateProductDto, priceCents inteiro, extra não viaja", async () => {
    const result = await createProductAction(
      productForm({ image: smallImage(), isActive: "false", position: "1", slug: "x" }),
    );
    expect(result).toEqual({ ok: true, name: "500M Divine", gameName: "Path of Exile 2" });

    const [path, body] = post.mock.calls[0];
    expect(path).toBe("/admin/products");
    const entries = formEntries(body);
    // `categoryId` vazio não viaja.
    expect(Object.keys(entries).sort()).toEqual(
      // Plataforma não viaja (2026-10-08): o backend usa a primeira do jogo.
      ["gameId", "image", "name", "priceCents", "tabId", "serverId"].sort(),
    );
    expect(entries).toMatchObject({
      gameId: "game1",
      name: "500M Divine",
      priceCents: "5000",
      tabId: "tab1",
      serverId: "srv1",
    });
    expect(Number.isInteger(Number(entries.priceCents))).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/produtos");
  });

  it.each([
    [401, { ok: false, reason: "unauthenticated" }],
    [403, { ok: false, reason: "forbidden" }],
    [400, { ok: false, reason: "invalid" }],
    [404, { ok: false, reason: "invalid" }],
    [500, { ok: false, reason: "error" }],
    [0, { ok: false, reason: "error" }],
  ])("status %i → %o, e a mensagem do backend não é ecoada", async (status, expected) => {
    post.mockResolvedValue(apiFail(status, "eco <b>do cliente</b>"));
    const result = await createProductAction(productForm());
    expect(result).toMatchObject(expected);
    expect(JSON.stringify(result)).not.toContain("eco");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("preço 0 (2026-11-09): passa para a API; recusado, pede o preço", async () => {
    post.mockResolvedValue(apiFail(400, "eco"));
    const result = await createProductAction(productForm({ priceCents: "0" }));
    expect(post).toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("preço") });
  });
});

describe("updateProductAction", () => {
  it("sem sessão / não-ADMIN não chamam a API", async () => {
    role.mockResolvedValue(null);
    expect(await updateProductAction("p1", productForm())).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
    role.mockResolvedValue("USER");
    expect(await updateProductAction("p1", productForm())).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it("id com cara de caminho é recusado sem API", async () => {
    expect(await updateProductAction("../orders", productForm())).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it("input inválido → invalid, sem API", async () => {
    expect(await updateProductAction("p1", productForm({ priceCents: "-3" }))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it("imagem acima de 5 MB é recusada", async () => {
    expect(await updateProductAction("p1", productForm({ image: bigImage() }))).toMatchObject({
      ok: false,
      reason: "invalid",
      message: "A imagem precisa ter no máximo 5 MB.",
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it("caminho feliz: gameId NÃO viaja (UpdateProductDto o omite), sem imagem mantém a arte", async () => {
    const result = await updateProductAction("p1", productForm({ categoryId: "cat1" }));
    expect(result).toEqual({ ok: true, name: "500M Divine", gameName: "Path of Exile 2" });

    const [path, body] = patch.mock.calls[0];
    expect(path).toBe("/admin/products/p1");
    const entries = formEntries(body);
    expect(entries).not.toHaveProperty("gameId");
    expect(entries).not.toHaveProperty("image");
    expect(entries).toMatchObject({ priceCents: "5000", serverId: "srv1", categoryId: "cat1" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/produtos");
  });

  it("nome em inglês: cadastro só manda preenchido; edição sempre manda (vazio apaga)", async () => {
    await createProductAction(productForm({ nameEn: "  500M Divine Orbs " }));
    expect(formEntries(post.mock.calls[0][1]).nameEn).toBe("500M Divine Orbs");
    await createProductAction(productForm({ nameEn: "  " }));
    expect(formEntries(post.mock.calls[1][1])).not.toHaveProperty("nameEn");

    await updateProductAction("p1", productForm({ nameEn: "" }));
    expect(formEntries(patch.mock.calls[0][1]).nameEn).toBe("");
    expect(await updateProductAction("p1", productForm({ nameEn: "x".repeat(161) }))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("servidor e categoria VAZIOS viajam como \"\" — é assim que o PATCH remove", async () => {
    await updateProductAction("p1", productForm({ serverId: "", categoryId: "" }));
    const entries = formEntries(patch.mock.calls[0][1]);
    expect(entries).toHaveProperty("serverId", "");
    expect(entries).toHaveProperty("categoryId", "");
  });

  it("pricing: validado, REMONTADO (chave extra some) e enviado como JSON", async () => {
    const pricing = { mode: "FIXED", baseHours: 2, evil: "<x>" };
    await updateProductAction("p1", productForm({ pricing: JSON.stringify(pricing) }));
    const entries = formEntries(patch.mock.calls[0][1]);
    expect(JSON.parse(String(entries.pricing))).toEqual({ mode: "FIXED", baseHours: 2 });
    expect(entries).not.toHaveProperty("productType");
  });

  it("pricing \"null\" limpa na edição; ausente não viaja", async () => {
    await updateProductAction("p1", productForm({ pricing: "null" }));
    expect(formEntries(patch.mock.calls[0][1])).toHaveProperty("pricing", "null");
    await updateProductAction("p1", productForm());
    expect(formEntries(patch.mock.calls[1][1])).not.toHaveProperty("pricing");
  });

  it("no CADASTRO, pricing null não viaja; regra válida viaja", async () => {
    await createProductAction(productForm({ pricing: "null" }));
    expect(formEntries(post.mock.calls[0][1])).not.toHaveProperty("pricing");
    const rule = { mode: "QUANTITY", unitLabel: "Horas", min: 1, max: 10, step: 1 };
    await createProductAction(productForm({ pricing: JSON.stringify(rule) }));
    expect(JSON.parse(String(formEntries(post.mock.calls[1][1]).pricing))).toEqual(rule);
  });

  it("no CADASTRO, vazio continua não viajando", async () => {
    await createProductAction(productForm({ serverId: "", categoryId: "" }));
    const entries = formEntries(post.mock.calls[0][1]);
    expect(entries).not.toHaveProperty("serverId");
    expect(entries).not.toHaveProperty("categoryId");
  });

  it.each([
    [401, "unauthenticated"],
    [403, "forbidden"],
    [400, "invalid"],
    [404, "invalid"],
    [500, "error"],
    [0, "error"],
  ])("status %i → %s", async (status, reason) => {
    patch.mockResolvedValue(apiFail(status));
    expect(await updateProductAction("p1", productForm())).toMatchObject({ ok: false, reason });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("selo do card e categorias extras (2026-11-04)", () => {
  it("cadastro: manda só quando há", async () => {
    await createProductAction(productForm({ badgeText: "  Novo ", extraCategoryIds: '["c2","c3"]' }));
    const sent = post.mock.calls[0][1] as FormData;
    expect(sent.get("badgeText")).toBe("Novo");
    expect(sent.get("extraCategoryIds")).toBe('["c2","c3"]');

    await createProductAction(productForm());
    const empty = post.mock.calls[1][1] as FormData;
    expect(empty.has("badgeText")).toBe(false);
    expect(empty.has("extraCategoryIds")).toBe(false);
  });

  it("edição: vão sempre (vazio tira o selo; [] tira as extras)", async () => {
    await updateProductAction("p1", productForm({ serviceLabel: " Campanha " }));
    const sent = patch.mock.calls[0][1] as FormData;
    // "Nome no Selecionar serviço" saiu do painel (2026-11-26): não viaja mais.
    expect(sent.has("serviceLabel")).toBe(false);
    expect(sent.get("badgeText")).toBe("");
    expect(sent.get("extraCategoryIds")).toBe("[]");
  });

  it.each([
    ["selo longo", { badgeText: "x".repeat(25) }],
    ["extra com barra", { extraCategoryIds: '["../x"]' }],
    ["extras demais", { extraCategoryIds: JSON.stringify(Array.from({ length: 21 }, (_, i) => `c${i}`)) }],
    ["extras não-JSON", { extraCategoryIds: "[c1" }],
  ])("%s → invalid, sem API", async (_l, extra) => {
    expect(await updateProductAction("p1", productForm(extra))).toMatchObject({ ok: false, reason: "invalid" });
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("deleteProductAction", () => {
  it.each([[null], ["USER" as const]])("sessão %s não chama a API", async (r) => {
    role.mockResolvedValue(r);
    expect(await deleteProductAction("p1")).toMatchObject({ ok: false });
    expect(del).not.toHaveBeenCalled();
  });

  it("id inválido não chama a API", async () => {
    expect(await deleteProductAction("a/b")).toMatchObject({ ok: false });
    expect(del).not.toHaveBeenCalled();
  });

  it("caminho feliz chama DELETE e revalida a listagem", async () => {
    expect(await deleteProductAction("p1")).toEqual({ ok: true });
    expect(del).toHaveBeenCalledWith("/admin/products/p1");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/produtos");
  });

  it.each([
    [404, "Este produto já não existe."],
    [403, "Não conseguimos excluir agora. Tente novamente em instantes."],
    [500, "Não conseguimos excluir agora. Tente novamente em instantes."],
    [0, "Não conseguimos excluir agora. Tente novamente em instantes."],
  ])("status %i → mensagem própria", async (status, message) => {
    del.mockResolvedValue(apiFail(status));
    expect(await deleteProductAction("p1")).toEqual({ ok: false, message });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("saveProductOrderAction", () => {
  it.each([[null], ["USER" as const]])("sessão %s não chama a API", async (r) => {
    role.mockResolvedValue(r);
    expect(await saveProductOrderAction("g1", "tab1", ["a"])).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    ["lista vazia", []],
    ["acima de 1000", Array.from({ length: 1001 }, (_, i) => `p${i}`)],
    ["id que não é texto", [1, 2] as unknown as string[]],
  ])("lista inválida (%s) → recusa sem API", async (_l, ids) => {
    expect(await saveProductOrderAction("g1", "tab1", ids)).toEqual({
      ok: false,
      message: "Lista de produtos inválida.",
    });
    expect(put).not.toHaveBeenCalled();
  });

  it("aba inválida → recusa sem API", async () => {
    expect(await saveProductOrderAction("g1", "../x", ["a"])).toEqual({
      ok: false,
      message: "Aba inválida.",
    });
    expect(await saveProductOrderAction("g1", "", ["a"])).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });

  it("caminho feliz manda só gameId, tabId e ids", async () => {
    expect(await saveProductOrderAction("g1", "tab1", ["b", "a"])).toEqual({ ok: true });
    expect(put).toHaveBeenCalledWith("/admin/products/order", {
      gameId: "g1",
      tabId: "tab1",
      ids: ["b", "a"],
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/produtos");
  });

  it("ordem de uma categoria (2026-11-18) leva o categoryId; id inválido recusa", async () => {
    expect(await saveProductOrderAction("g1", "tab1", ["b", "a"], "chaves")).toEqual({ ok: true });
    expect(put).toHaveBeenLastCalledWith("/admin/products/order", {
      gameId: "g1",
      tabId: "tab1",
      ids: ["b", "a"],
      categoryId: "chaves",
    });
    put.mockClear();
    expect(await saveProductOrderAction("g1", "tab1", ["a"], "../x")).toEqual({
      ok: false,
      message: "Categoria inválida.",
    });
    expect(put).not.toHaveBeenCalled();
  });

  it("400 repassa a mensagem do backend (é acionável); o resto vira genérico", async () => {
    put.mockResolvedValue(apiFail(400, "Produto p9 não é deste jogo"));
    expect(await saveProductOrderAction("g1", "tab1", ["p9"])).toEqual({
      ok: false,
      message: "Produto p9 não é deste jogo",
    });
    put.mockResolvedValue(apiFail(0));
    expect(await saveProductOrderAction("g1", "tab1", ["p9"])).toMatchObject({
      ok: false,
      message: expect.stringContaining("Não conseguimos salvar a ordem"),
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("highlights (tópicos do card de PACOTE)", () => {
  it("normalizados: trim, vazios fora, enviados como JSON", async () => {
    await createProductAction(
      productForm({ highlights: JSON.stringify([" Manual Boosting ", "", "  ", "Entrega 24h"]) }),
    );
    const entries = formEntries(post.mock.calls[0][1]);
    expect(JSON.parse(String(entries.highlights))).toEqual(["Manual Boosting", "Entrega 24h"]);
  });

  it("ausente não viaja; \"[]\" limpa na edição", async () => {
    await createProductAction(productForm());
    expect(formEntries(post.mock.calls[0][1])).not.toHaveProperty("highlights");
    await updateProductAction("p1", productForm({ highlights: "[]" }));
    expect(formEntries(patch.mock.calls[0][1])).toHaveProperty("highlights", "[]");
  });

  it.each([
    ["13 tópicos", JSON.stringify(Array.from({ length: 13 }, (_, i) => `t${i}`)), "no máximo 12"],
    ["tópico de 201", JSON.stringify(["x".repeat(201)]), "200 caracteres"],
    ["não é JSON", "[", "inválidos"],
    ["não é lista de texto", JSON.stringify([{ html: "<b>" }]), ""],
    ["gigante", "x".repeat(4_001), "inválidos"],
  ])("%s → invalid, sem API", async (_l, highlights, message) => {
    const result = await updateProductAction("p1", productForm({ highlights }));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    if (message) expect(result.ok ? "" : result.message).toContain(message);
    expect(patch).not.toHaveBeenCalled();
  });

  it("linhas vazias não contam para o teto de 6", async () => {
    const list = Array.from({ length: 6 }, (_, i) => [`t${i}`, ""]).flat();
    await createProductAction(productForm({ highlights: JSON.stringify(list) }));
    expect(JSON.parse(String(formEntries(post.mock.calls[0][1]).highlights))).toHaveLength(6);
  });
});

describe("pricing de QUANTITY com presets", () => {
  const rule = { mode: "QUANTITY", unitLabel: "Gold", min: 100, max: 1_000_000, step: 100 };

  it("presets válidos viajam", async () => {
    await createProductAction(productForm({ pricing: JSON.stringify({ ...rule, presets: [100, 1000, 500_000] }) }));
    expect(JSON.parse(String(formEntries(post.mock.calls[0][1]).pricing)).presets).toEqual([100, 1000, 500_000]);
  });

  it.each([
    ["fora do passo", [150], "150"],
    ["acima do máximo", [2_000_000], ""],
    ["25 presets", Array.from({ length: 25 }, (_, i) => (i + 1) * 100), ""],
  ])("preset %s → invalid, sem API", async (_l, presets, message) => {
    const result = await createProductAction(productForm({ pricing: JSON.stringify({ ...rule, presets }) }));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    if (message) expect(result.ok ? "" : result.message).toContain(message);
    expect(post).not.toHaveBeenCalled();
  });
});

describe("reactivateProductAction", () => {
  it.each([[null], ["USER" as const]])("sessão %s não chama a API", async (r) => {
    role.mockResolvedValue(r);
    expect(await reactivateProductAction("p1")).toMatchObject({ ok: false });
    expect(postJson).not.toHaveBeenCalled();
  });

  it("id inválido não chama a API", async () => {
    expect(await reactivateProductAction("../x")).toMatchObject({ ok: false });
    expect(postJson).not.toHaveBeenCalled();
  });

  it("caminho feliz chama POST /reactivate e revalida Central e listagem", async () => {
    expect(await reactivateProductAction("p1")).toEqual({ ok: true });
    expect(postJson).toHaveBeenCalledWith("/admin/products/p1/reactivate", {});
    expect(revalidatePath).toHaveBeenCalledWith("/admin/jogos", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/produtos", "layout");
  });

  it.each([
    [404, "Este produto já não existe."],
    [400, "O jogo deste produto está desativado. Reative o jogo antes."],
    [500, "Não conseguimos reativar agora. Tente novamente em instantes."],
  ])("status %i → mensagem própria", async (status, message) => {
    postJson.mockResolvedValue(apiFail(status));
    expect(await reactivateProductAction("p1")).toEqual({ ok: false, message });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("saveProductPricesAction", () => {
  const items = [
    { id: "a", priceCents: 410, expectedPriceCents: 390 },
    { id: "b", priceCents: 3675, expectedPriceCents: 3500 },
  ];

  it.each([[null], ["USER" as const], ["SUPPORT" as const]])("sessão %s não chama a API", async (r) => {
    role.mockResolvedValue(r);
    expect(await saveProductPricesAction("g1", items)).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    ["lista vazia", []],
    ["acima de 1000", Array.from({ length: 1001 }, (_, i) => ({ id: `p${i}`, priceCents: 1, expectedPriceCents: 1 }))],
    ["preço zero", [{ id: "a", priceCents: 0, expectedPriceCents: 1 }]],
    ["preço com 3 casas em centavos", [{ id: "a", priceCents: 4.105, expectedPriceCents: 1 }]],
    ["id com barra", [{ id: "../x", priceCents: 1, expectedPriceCents: 1 }]],
  ])("lista inválida (%s) → recusa sem API", async (_l, list) => {
    role.mockResolvedValue("ADMIN");
    expect(await saveProductPricesAction("g1", list as typeof items)).toEqual({
      ok: false,
      message: "Lista de alterações inválida.",
    });
    expect(put).not.toHaveBeenCalled();
  });

  it("manda só os campos do DTO e revalida as telas", async () => {
    role.mockResolvedValue("ADMIN");
    put.mockResolvedValue(apiOk({ saved: 2 }));
    const extra = items.map((item) => ({ ...item, injected: true }));
    expect(await saveProductPricesAction("g1", extra)).toEqual({ ok: true, saved: 2 });
    expect(put).toHaveBeenCalledWith("/admin/products/prices", { gameId: "g1", items });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/jogos", "layout");
  });

  it("Consulte aqui (2026-12-07): só a bandeira, booleana", async () => {
    role.mockResolvedValue("ADMIN");
    put.mockResolvedValue(apiOk({ saved: 1 }));
    await saveProductPricesAction("g1", [{ id: "a", expectedPriceCents: 390, consultOnly: true }]);
    expect(put).toHaveBeenCalledWith("/admin/products/prices", {
      gameId: "g1",
      items: [{ id: "a", expectedPriceCents: 390, consultOnly: true }],
    });
    put.mockClear();
    const bad = [{ id: "a", expectedPriceCents: 390, consultOnly: "sim" }];
    expect(await saveProductPricesAction("g1", bad as never)).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });

  it("nome e categoria: só os campos trocados, nome aparado", async () => {
    role.mockResolvedValue("ADMIN");
    put.mockResolvedValue(apiOk({ saved: 2 }));
    await saveProductPricesAction("g1", [
      { id: "a", expectedPriceCents: 390, name: " Novo ", expectedName: "Velho" },
      { id: "b", expectedPriceCents: 3500, categoryId: null, expectedCategoryId: "cat1" },
    ]);
    expect(put).toHaveBeenCalledWith("/admin/products/prices", {
      gameId: "g1",
      items: [
        { id: "a", expectedPriceCents: 390, name: "Novo", expectedName: "Velho" },
        { id: "b", expectedPriceCents: 3500, categoryId: null, expectedCategoryId: "cat1" },
      ],
    });
  });

  it.each([
    ["linha sem mudança", { id: "a", expectedPriceCents: 1 }],
    ["nome curto", { id: "a", expectedPriceCents: 1, name: " x ", expectedName: "ab" }],
    ["nome sem o lido", { id: "a", expectedPriceCents: 1, name: "Novo" }],
    ["categoria com barra", { id: "a", expectedPriceCents: 1, categoryId: "../x", expectedCategoryId: null }],
    ["mínima sem a lida", { id: "a", expectedPriceCents: 1, minUnits: 10 }],
    ["mínima zero", { id: "a", expectedPriceCents: 1, minUnits: 0, expectedMinUnits: 1 }],
    ["mínima quebrada", { id: "a", expectedPriceCents: 1, minUnits: 1.5, expectedMinUnits: 1 }],
    ["mínima acima do teto", { id: "a", expectedPriceCents: 1, minUnits: 1_000_001, expectedMinUnits: 1 }],
  ])("linha inválida (%s) → recusa sem API", async (_l, item) => {
    role.mockResolvedValue("ADMIN");
    expect(await saveProductPricesAction("g1", [item] as typeof items)).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });

  it("quantidade mínima (2026-11-26) vai com a lida", async () => {
    role.mockResolvedValue("ADMIN");
    put.mockResolvedValue(apiOk({ saved: 1 }));
    await saveProductPricesAction("g1", [{ id: "a", expectedPriceCents: 390, minUnits: 100, expectedMinUnits: 1 }]);
    expect(put).toHaveBeenCalledWith("/admin/products/prices", {
      gameId: "g1",
      items: [{ id: "a", expectedPriceCents: 390, minUnits: 100, expectedMinUnits: 1 }],
    });
  });

  it("409 repassa a mensagem do backend (diz qual preço mudou)", async () => {
    role.mockResolvedValue("ADMIN");
    put.mockResolvedValue(apiFail(409, "Nada foi salvo: um preço mudou: 1K Chaos Orb (Hardcore)."));
    expect(await saveProductPricesAction("g1", items)).toEqual({
      ok: false,
      message: "Nada foi salvo: um preço mudou: 1K Chaos Orb (Hardcore).",
    });
  });

  it("erro 500 vira mensagem genérica", async () => {
    role.mockResolvedValue("ADMIN");
    put.mockResolvedValue(apiFail(500, "stack interno"));
    const result = await saveProductPricesAction("g1", items);
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).not.toContain("stack");
  });
});

describe("troca de servidor e duplicar (2026-11-30)", () => {
  it("servidor vai com o lido como trava", async () => {
    put.mockResolvedValue(apiOk({ saved: 1 }));
    await saveProductPricesAction("g1", [
      { id: "a", expectedPriceCents: 390, serverId: "s2", expectedServerId: "s1", categoryId: "c2", expectedCategoryId: "c1" },
    ]);
    expect(put).toHaveBeenCalledWith("/admin/products/prices", {
      gameId: "g1",
      items: [
        { id: "a", expectedPriceCents: 390, categoryId: "c2", expectedCategoryId: "c1", serverId: "s2", expectedServerId: "s1" },
      ],
    });
  });

  it("servidor com barra é recusado sem API", async () => {
    expect(
      await saveProductPricesAction("g1", [{ id: "a", expectedPriceCents: 1, serverId: "../x", expectedServerId: null }]),
    ).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });

  it("duplicar manda ids e o destino, e revalida", async () => {
    postJson.mockResolvedValue(apiOk({ created: 2 }));
    expect(await duplicateProductsAction("g1", ["a", "b"], "s2")).toEqual({ ok: true, created: 2 });
    expect(postJson).toHaveBeenCalledWith("/admin/products/duplicate", { gameId: "g1", ids: ["a", "b"], serverId: "s2" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/jogos", "layout");
  });

  it("duplicar no mesmo servidor não manda serverId", async () => {
    postJson.mockResolvedValue(apiOk({ created: 1 }));
    await duplicateProductsAction("g1", ["a"], null);
    expect(postJson).toHaveBeenCalledWith("/admin/products/duplicate", { gameId: "g1", ids: ["a"] });
  });

  it.each([
    ["vazia", []],
    ["repetida", ["a", "a"]],
    ["acima de 200", Array.from({ length: 201 }, (_, i) => `p${i}`)],
    ["id com barra", ["../x"]],
  ])("lista %s → recusa sem API", async (_l, ids) => {
    expect(await duplicateProductsAction("g1", ids, null)).toEqual({ ok: false, message: "Lista de produtos inválida." });
    expect(postJson).not.toHaveBeenCalled();
  });

  it("sessão sem catálogo não chama a API", async () => {
    role.mockResolvedValue("SUPPORT");
    expect(await duplicateProductsAction("g1", ["a"], null)).toMatchObject({ ok: false });
    expect(postJson).not.toHaveBeenCalled();
  });

  it("400 do backend mostra a mensagem dele", async () => {
    postJson.mockResolvedValue(apiFail(400, "A aba destes produtos não aparece no servidor escolhido."));
    expect(await duplicateProductsAction("g1", ["a"], "s2")).toEqual({
      ok: false,
      message: "A aba destes produtos não aparece no servidor escolhido.",
    });
  });
});

describe("desconto no Editar preços (2026-11-30)", () => {
  it("vai com o lido como trava", async () => {
    put.mockResolvedValue(apiOk({ saved: 1 }));
    await saveProductPricesAction("g1", [{ id: "a", expectedPriceCents: 390, discountPercent: 10, expectedDiscountPercent: 0 }]);
    expect(put).toHaveBeenCalledWith("/admin/products/prices", {
      gameId: "g1",
      items: [{ id: "a", expectedPriceCents: 390, discountPercent: 10, expectedDiscountPercent: 0 }],
    });
  });

  it.each([
    ["sem o lido", { id: "a", expectedPriceCents: 1, discountPercent: 10 }],
    ["acima de 90", { id: "a", expectedPriceCents: 1, discountPercent: 91, expectedDiscountPercent: 0 }],
    ["fração", { id: "a", expectedPriceCents: 1, discountPercent: 2.5, expectedDiscountPercent: 0 }],
  ])("desconto inválido (%s) → recusa sem API", async (_l, item) => {
    expect(await saveProductPricesAction("g1", [item] as Parameters<typeof saveProductPricesAction>[1])).toMatchObject({ ok: false });
    expect(put).not.toHaveBeenCalled();
  });
});
