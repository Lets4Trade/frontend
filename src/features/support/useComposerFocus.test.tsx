import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConversationThread } from "./ConversationThread";
import type { ConversationSummary } from "./types";
import { restoreDraft, useComposerFocus } from "./useComposerFocus";

vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element -- stub de teste
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

const send = vi.fn<(text: string) => Promise<boolean>>();
vi.mock("./useConversation", () => ({
  useConversation: () => ({
    messages: [],
    loading: false,
    error: null,
    status: "online",
    send,
    sendImage: vi.fn(),
    close: vi.fn(),
    closed: false,
  }),
}));

function mouse(fine: boolean) {
  window.matchMedia = ((query: string) => ({ matches: fine && query === "(pointer: fine)" })) as typeof window.matchMedia;
}

beforeEach(() => {
  mouse(true);
  send.mockReset();
});

function Page({ dialog = false }: { dialog?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useComposerFocus(ref);
  return (
    <div>
      <p>área vazia</p>
      <button type="button">Botão</button>
      <input aria-label="Busca" />
      <input aria-label="Mensagem" ref={ref} />
      {dialog ? <div role="dialog">janela</div> : null}
    </div>
  );
}

describe("cursor na caixa de mensagem (2026-12-15)", () => {
  it("abre já na caixa e volta ao clicar numa área vazia", async () => {
    render(<Page />);
    const box = screen.getByLabelText("Mensagem");
    expect(box).toHaveFocus();
    act(() => box.blur());
    await userEvent.click(screen.getByText("área vazia"));
    expect(box).toHaveFocus();
  });

  it("digitar fora da caixa escreve nela, sem perder a primeira letra", async () => {
    render(<Page />);
    await userEvent.click(screen.getByText("Botão"));
    expect(screen.getByText("Botão")).toHaveFocus();
    await userEvent.keyboard("oi");
    expect(screen.getByLabelText("Mensagem")).toHaveValue("oi");
  });

  it("não tira o cursor de outro campo", async () => {
    render(<Page />);
    await userEvent.click(screen.getByLabelText("Busca"));
    await userEvent.keyboard("divine");
    expect(screen.getByLabelText("Busca")).toHaveValue("divine");
    expect(screen.getByLabelText("Mensagem")).toHaveValue("");
  });

  it("com uma janela aberta por cima, não puxa o cursor", async () => {
    render(<Page dialog />);
    await userEvent.click(screen.getByText("área vazia"));
    await userEvent.keyboard("oi");
    expect(screen.getByLabelText("Mensagem")).not.toHaveFocus();
    expect(screen.getByLabelText("Mensagem")).toHaveValue("");
  });

  it("no celular não foca sozinho (abriria o teclado)", async () => {
    mouse(false);
    render(<Page />);
    await userEvent.click(screen.getByText("área vazia"));
    expect(screen.getByLabelText("Mensagem")).not.toHaveFocus();
  });

  it("restoreDraft: o que falhou vem antes do que já foi digitado", () => {
    expect(restoreDraft("oi", "")).toBe("oi");
    expect(restoreDraft("oi", "tudo bem?")).toBe("oi tudo bem?");
  });
});

describe("enviar no popup", () => {
  const conversation = { id: "c1", subject: "Dúvida", status: "ABERTA", orderReference: null } as ConversationSummary;

  it.each([
    ["Enter", async () => userEvent.keyboard("{Enter}")],
    ["botão", async () => userEvent.click(screen.getByLabelText("Enviar mensagem"))],
  ])("pelo %s: a caixa esvazia, mantém o cursor e aceita a próxima durante o envio", async (_name, submit) => {
    let finish: (ok: boolean) => void = () => undefined;
    send.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    render(<ConversationThread conversation={conversation} onBack={() => undefined} />);
    const box = screen.getByLabelText("Escrever mensagem");
    await userEvent.type(box, "primeira");
    await submit();
    expect(send).toHaveBeenCalledWith("primeira");
    expect(box).toHaveValue("");
    expect(box).toHaveFocus();
    await userEvent.keyboard("segunda");
    await act(async () => finish(true));
    expect(box).toHaveValue("segunda");
    expect(box).toHaveFocus();
  });

  it("falhou: o texto volta para a caixa", async () => {
    send.mockResolvedValue(false);
    render(<ConversationThread conversation={conversation} onBack={() => undefined} />);
    const box = screen.getByLabelText("Escrever mensagem");
    await userEvent.type(box, "minha mensagem{Enter}");
    await waitFor(() => expect(box).toHaveValue("minha mensagem"));
    expect(box).toHaveFocus();
  });
});
