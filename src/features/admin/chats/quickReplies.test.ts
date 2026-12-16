import { describe, expect, it } from "vitest";
import { applyQuickReply, canEditQuickReplies, matchQuickReplies, normalizeShortcut, searchQuickReplies, slashToken, type QuickReply } from "./quickReplies";

const replies: QuickReply[] = [
  { id: "1", shortcut: "obg", body: "Obrigado por contar conosco!" },
  { id: "2", shortcut: "obrigado-pix", body: "Recebemos o Pix, obrigado!" },
  { id: "3", shortcut: "pix", body: "Nossa chave Pix é..." },
];

describe("slashToken", () => {
  it("acha o atalho no começo ou depois de espaço", () => {
    expect(slashToken("/ob", 3)).toEqual({ start: 0, end: 3, query: "ob" });
    expect(slashToken("oi /OBG", 7)).toEqual({ start: 3, end: 7, query: "obg" });
    expect(slashToken("oi\n/", 4)).toEqual({ start: 3, end: 4, query: "" });
  });

  it("com o cursor no meio, a palavra inteira é trocada", () => {
    expect(slashToken("/obg tudo", 2)).toEqual({ start: 0, end: 4, query: "o" });
  });

  it("não confunde com barra no meio de palavra, link ou acento", () => {
    expect(slashToken("e/ou", 4)).toBeNull();
    expect(slashToken("https://x", 9)).toBeNull();
    expect(slashToken("/ação", 5)).toBeNull();
    expect(slashToken("oi ", 3)).toBeNull();
    expect(slashToken("", 0)).toBeNull();
  });
});

describe("matchQuickReplies", () => {
  it("igual, depois começa com, depois contém", () => {
    expect(matchQuickReplies(replies, "obg").map((r) => r.id)).toEqual(["1"]);
    expect(matchQuickReplies(replies, "ob").map((r) => r.id)).toEqual(["1", "2"]);
    expect(matchQuickReplies(replies, "pix").map((r) => r.id)).toEqual(["3", "2"]);
  });

  it("só a barra mostra todas", () => {
    expect(matchQuickReplies(replies, "")).toHaveLength(3);
  });
});

describe("searchQuickReplies", () => {
  const ids = (search: string) => searchQuickReplies(replies, search).map((reply) => reply.id);

  it("vazio mostra todas, na ordem da lista", () => {
    expect(ids("")).toEqual(["1", "2", "3"]);
    expect(ids("  / ")).toEqual(["1", "2", "3"]);
  });

  it("acha pelo atalho ou pelo texto, atalho primeiro", () => {
    expect(ids("/PIX")).toEqual(["2", "3"]);
    expect(ids("obrigado")).toEqual(["2", "1"]);
    expect(ids("nada disso")).toEqual([]);
  });

  it("ignora acento e exige todas as palavras, em qualquer ordem", () => {
    const list: QuickReply[] = [{ id: "a", shortcut: "prazo", body: "A entrega é feita em até 30 minutos, você recebe aqui." }];
    expect(searchQuickReplies(list, "voce ate").length).toBe(1);
    expect(searchQuickReplies(list, "minutos ENTREGA").length).toBe(1);
    expect(searchQuickReplies(list, "entrega amanhã").length).toBe(0);
  });
});

describe("applyQuickReply", () => {
  it("troca o atalho pelo texto e põe o cursor no fim dele", () => {
    const token = slashToken("Oi! /obg", 8)!;
    expect(applyQuickReply("Oi! /obg", token, "Obrigado!")).toEqual({ text: "Oi! Obrigado!", caret: 13 });
  });
});

describe("normalizeShortcut", () => {
  it("tira a barra, espaços e maiúsculas", () => {
    expect(normalizeShortcut("  /OBG ")).toBe("obg");
  });
});

describe("canEditQuickReplies", () => {
  it("admin e editor editam; atendente, redator e cliente não", () => {
    expect(canEditQuickReplies("ADMIN")).toBe(true);
    expect(canEditQuickReplies("EDITOR")).toBe(true);
    expect(canEditQuickReplies("SUPPORT")).toBe(false);
    expect(canEditQuickReplies("WRITER")).toBe(false);
    expect(canEditQuickReplies("USER")).toBe(false);
    expect(canEditQuickReplies(null)).toBe(false);
  });
});
