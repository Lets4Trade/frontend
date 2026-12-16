import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type State = "loading" | "off" | "on" | "blocked" | "ios-install" | "unsupported";
const push = vi.hoisted(() => ({ state: "off" as string, listeners: new Set<() => void>(), enable: vi.fn() }));

vi.mock("./push", () => ({
  disableNotify: vi.fn(),
  enableNotify: push.enable,
  pageNotificationsOn: () => false,
  readNotifyState: () => push.state,
  refreshNotify: vi.fn(),
  serverNotifyState: () => "loading",
  subscribeNotify: (listener: () => void) => {
    push.listeners.add(listener);
    return () => push.listeners.delete(listener);
  },
}));
vi.mock("./socket", () => ({ useSupportSocket: () => ({ socket: null }) }));

import { OrderNotifyInvite } from "./ReplyAlerts";

function become(state: State) {
  push.state = state;
  push.listeners.forEach((listener) => listener());
}

beforeEach(() => {
  push.state = "off";
  push.enable.mockReset();
});
afterEach(cleanup);

describe("OrderNotifyInvite (chat do pedido)", () => {
  it("aceitou: pede a permissão no clique e confirma", async () => {
    push.enable.mockImplementation(async () => {
      become("on");
      return null;
    });
    render(<OrderNotifyInvite />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ativar avisos" })));
    expect(push.enable).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("Avisos ligados");
    expect(screen.getByRole("button", { name: "Desligar" })).toBeTruthy();
  });

  it("recusou: explica como liberar, uma vez só", async () => {
    push.enable.mockImplementation(async () => {
      become("blocked");
      return "O navegador bloqueou os avisos.";
    });
    render(<OrderNotifyInvite />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ativar avisos" })));
    expect(screen.getByRole("status").textContent).toContain("bloqueados");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sem suporte (ou ainda carregando): não aparece", () => {
    for (const state of ["unsupported", "loading"] as const) {
      push.state = state;
      const { container } = render(<OrderNotifyInvite />);
      expect(container.innerHTML).toBe("");
      cleanup();
    }
  });
});
