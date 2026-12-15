// @vitest-environment node
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { renderSiteIcon, SITE_ICONS } from "./siteIcon";

const webp = () =>
  sharp({ create: { width: 108, height: 90, channels: 4, background: { r: 255, g: 115, b: 0, alpha: 1 } } }).webp().toBuffer();

describe("ícone do site em PNG (2026-12-15)", () => {
  it.each(Object.entries(SITE_ICONS))("%s sai PNG e quadrado, mesmo com arte WebP não quadrada", async (_file, variant) => {
    const meta = await sharp(await renderSiteIcon(await webp(), variant)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", variant.size, variant.size]);
  });

  it("aba transparente; iPhone e Android com fundo", async () => {
    const corner = async (file: string) =>
      [...(await sharp(await renderSiteIcon(await webp(), SITE_ICONS[file])).ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer())];
    expect((await corner("192.png"))[3]).toBe(0);
    expect(await corner("apple.png")).toEqual([0, 0, 0, 255]);
    expect(await corner("maskable.png")).toEqual([0, 0, 0, 255]);
  });
});
