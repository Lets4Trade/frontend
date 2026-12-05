import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `true` imita o `images.unoptimized` de produção: `srcSet` vazio, só `src`. */
const imageMode = vi.hoisted(() => ({ unoptimized: false }));

vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element -- stub de teste
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
  // Basta o formato que o `<picture>` consome: `srcSet` e os atributos do `<img>`.
  getImageProps: ({ src, ...rest }: { src: string } & Record<string, unknown>) => ({
    props: {
      src,
      srcSet: imageMode.unoptimized ? undefined : `${src} 1x`,
      alt: rest.alt,
      loading: rest.loading,
      fetchPriority: rest.fetchPriority,
    },
  }),
}));

import { GameBannerSlider } from "./GameBannerSlider";
import type { GameBanner } from "./types";

const banner = (id: string, href?: string): GameBanner => ({
  id,
  image: { src: `/${id}.webp`, alt: "", width: 1715, height: 490 },
  href,
});
const three = [banner("a", "/promo"), banner("b"), banner("c")];

const activeSlide = () =>
  screen.getAllByRole("group", { hidden: true }).findIndex((slide) => slide.getAttribute("aria-hidden") === "false");

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: reduce }) as unknown as typeof window.matchMedia;
}

describe("GameBannerSlider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockReducedMotion(false);
  });
  afterEach(() => vi.useRealTimers());

  it("um banner só: sem setas nem barrinhas", () => {
    render(<GameBannerSlider banners={[banner("a")]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("setas, barrinhas e teclado trocam de banner (e dão a volta)", () => {
    render(<GameBannerSlider banners={three} />);
    expect(activeSlide()).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Próximo banner" }));
    expect(activeSlide()).toBe(1);
    // Celular (abaixo da arte) e computador (sobre ela): dois conjuntos de barrinhas.
    fireEvent.click(screen.getAllByRole("button", { name: "Ver banner 3 de 3" })[1]);
    expect(activeSlide()).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Próximo banner" }));
    expect(activeSlide()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Banner anterior" }));
    expect(activeSlide()).toBe(2);

    fireEvent.keyDown(screen.getByRole("region"), { key: "ArrowRight" });
    expect(activeSlide()).toBe(0);
    for (const dot of screen.getAllByRole("button", { name: "Ver banner 1 de 3" })) {
      expect(dot.getAttribute("aria-current")).toBe("true");
    }
  });

  it("passa sozinho a cada 6s e pausa com o mouse em cima", () => {
    render(<GameBannerSlider banners={three} />);
    act(() => vi.advanceTimersByTime(6000));
    expect(activeSlide()).toBe(1);

    fireEvent.mouseEnter(screen.getByRole("region"));
    act(() => vi.advanceTimersByTime(20000));
    expect(activeSlide()).toBe(1);

    fireEvent.mouseLeave(screen.getByRole("region"));
    act(() => vi.advanceTimersByTime(6000));
    expect(activeSlide()).toBe(2);
  });

  it("parado com prefers-reduced-motion e na prévia (autoPlay=false)", () => {
    mockReducedMotion(true);
    const { unmount } = render(<GameBannerSlider banners={three} />);
    act(() => vi.advanceTimersByTime(20000));
    expect(activeSlide()).toBe(0);
    unmount();

    mockReducedMotion(false);
    render(<GameBannerSlider banners={three} autoPlay={false} />);
    act(() => vi.advanceTimersByTime(20000));
    expect(activeSlide()).toBe(0);
  });

  it("slide escondido fica inerte (o link dele não recebe foco)", () => {
    render(<GameBannerSlider banners={three} />);
    fireEvent.click(screen.getByRole("button", { name: "Próximo banner" }));
    const first = screen.getAllByRole("group", { hidden: true })[0];
    expect(first.hasAttribute("inert")).toBe(true);
    expect(first.querySelector("a")?.getAttribute("href")).toBe("/promo");
  });

  it("com arte de celular: <picture> com a fonte do celular e UMA <img> só (a do computador)", () => {
    const withMobile: GameBanner = {
      ...banner("a"),
      mobileImage: { src: "/a-mobile.webp", alt: "", width: 800, height: 400 },
    };
    const { container } = render(<GameBannerSlider banners={[withMobile, banner("b")]} />);

    const picture = container.querySelector("picture");
    const source = picture?.querySelector("source");
    expect(source?.getAttribute("media")).toBe("(max-width: 639px)");
    expect(source?.getAttribute("srcset")).toBe("/a-mobile.webp 1x");
    expect(picture?.querySelectorAll("img")).toHaveLength(1);
    expect(picture?.querySelector("img")?.getAttribute("src")).toBe("/a.webp");
    // Primeira arte: prioridade alta pela fonte escolhida, sem preload de uma só.
    expect(picture?.querySelector("img")?.getAttribute("fetchpriority")).toBe("high");
    // Banner sem arte de celular continua na <Image> de sempre.
    expect(container.querySelectorAll("picture")).toHaveLength(1);
  });

  it("sem o otimizador de imagens (2026-12-05): a fonte do celular usa o src, senão o celular via a arte do computador cortada", () => {
    imageMode.unoptimized = true;
    try {
      const withMobile: GameBanner = {
        ...banner("a"),
        mobileImage: { src: "/a-mobile.webp", alt: "", width: 800, height: 400 },
      };
      const { container } = render(<GameBannerSlider banners={[withMobile]} />);
      expect(container.querySelector("picture source")?.getAttribute("srcset")).toBe("/a-mobile.webp");
    } finally {
      imageMode.unoptimized = false;
    }
  });

  it("celular (2026-11-18): setas escondidas e barrinhas menores ABAIXO da arte", () => {
    render(<GameBannerSlider banners={three} />);
    for (const name of ["Banner anterior", "Próximo banner"]) {
      expect(screen.getByRole("button", { name }).className).toContain("max-sm:hidden");
    }
    const [onArt, below] = screen.getAllByRole("button", { name: "Ver banner 1 de 3" }).map((dot) => dot.parentElement!);
    expect(onArt.className).toContain("max-sm:hidden");
    expect(onArt.className).toContain("absolute");
    expect(below.className).toContain("sm:hidden");
    expect(below.className).not.toContain("absolute");
    // Abaixo da caixa da arte, não dentro dela.
    expect(below.parentElement?.tagName).toBe("SECTION");
  });
});
