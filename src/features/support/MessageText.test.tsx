import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MessageText, messageParts } from "./MessageText";

describe("messageParts", () => {
  it("texto sem link fica inteiro", () => {
    expect(messageParts("Olá, tudo bem?")).toEqual([{ text: "Olá, tudo bem?" }]);
  });

  it("separa o link do texto em volta", () => {
    expect(messageParts("Acesse https://www.lets4trade.com.br/pathofexile2 para ver")).toEqual([
      { text: "Acesse " },
      { text: "https://www.lets4trade.com.br/pathofexile2", href: "https://www.lets4trade.com.br/pathofexile2" },
      { text: " para ver" },
    ]);
  });

  it("www. sem protocolo vira https", () => {
    expect(messageParts("www.google.com")).toEqual([{ text: "www.google.com", href: "https://www.google.com/" }]);
  });

  it("pontuação e parêntese da frase ficam fora do link", () => {
    expect(messageParts("Veja https://x.com/a.")).toEqual([
      { text: "Veja " },
      { text: "https://x.com/a", href: "https://x.com/a" },
      { text: "." },
    ]);
    expect(messageParts("(link: https://x.com/a)")).toEqual([
      { text: "(link: " },
      { text: "https://x.com/a", href: "https://x.com/a" },
      { text: ")" },
    ]);
  });

  it("mantém parêntese que faz parte do endereço e a query", () => {
    const url = "https://pt.wikipedia.org/wiki/Diablo_(série)?a=1&b=2";
    expect(messageParts(url)[0]?.text).toBe(url);
  });

  it("vários links na mesma mensagem", () => {
    const parts = messageParts("um https://a.com e dois http://b.com.br/x");
    expect(parts.filter((part) => part.href).map((part) => part.text)).toEqual(["https://a.com", "http://b.com.br/x"]);
  });

  it("nunca gera href que não seja http/https", () => {
    for (const text of ["javascript:alert(1)", "data:text/html,oi", "https://localhost", "www."]) {
      expect(messageParts(text).every((part) => !part.href)).toBe(true);
    }
  });
});

describe("MessageText", () => {
  it("o link abre em outra aba, sem acesso à janela do chat", () => {
    render(
      <p>
        <MessageText text="Pague aqui: https://pay.exemplo.com/abc" />
      </p>,
    );
    const link = screen.getByRole("link", { name: "https://pay.exemplo.com/abc" });
    expect(link.getAttribute("href")).toBe("https://pay.exemplo.com/abc");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("noreferrer");
  });
});
