import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import {
  canDecodeIcon,
  isCustomIcon,
  makeCustomIcon,
  maxIconBytes,
} from "../src/domain/custom-icon";

const png = readFileSync(
  new URL("../public/icons/icon-32.png", import.meta.url),
);

afterEach(() => vi.unstubAllGlobals());

test("按字节识别图标，而文件名和声明的 MIME 类型不能绕过验证", () => {
  const icon = makeCustomIcon(png)!;
  expect(icon).toEqual({
    source: "custom",
    dataUrl: `data:image/png;base64,${png.toString("base64")}`,
  });
  expect(isCustomIcon(icon)).toBe(true);
  expect(
    isCustomIcon({
      ...icon,
      dataUrl: icon.dataUrl.replace("image/png", "image/jpeg"),
    }),
  ).toBe(false);
  expect(
    isCustomIcon({ ...icon, dataUrl: "https://example.test/icon.png" }),
  ).toBe(false);
  expect(
    makeCustomIcon(
      new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    ),
  ).toBeUndefined();
  expect(makeCustomIcon(new TextEncoder().encode("MZ"))).toBeUndefined();
});

test.each([
  [[0xff, 0xd8, 0xff, 0xe0], "jpeg"],
  [[0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], "webp"],
])("识别光栅图像的文件头 %s", (header, type) => {
  const icon = makeCustomIcon(Uint8Array.from(header))!;
  expect(icon.dataUrl).toMatch(`data:image/${type};base64,`);
  expect(isCustomIcon(icon)).toBe(true);
});

test("以解码后字节数执行 256 KB 上限", () => {
  const bytes = Buffer.alloc(maxIconBytes + 1);
  png.copy(bytes);
  expect(isCustomIcon(makeCustomIcon(bytes.subarray(0, maxIconBytes)))).toBe(
    true,
  );
  expect(makeCustomIcon(bytes)).toBeUndefined();
  expect(
    isCustomIcon({
      source: "custom",
      dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
    }),
  ).toBe(false);
});

test("文件头正确但浏览器解码失败的图片被拒绝", async () => {
  const decode = vi.fn().mockRejectedValue(new Error("Invalid image"));
  vi.stubGlobal("createImageBitmap", decode);
  await expect(
    canDecodeIcon(makeCustomIcon(png.subarray(0, 8))!),
  ).resolves.toBe(false);
  expect(decode).toHaveBeenCalledWith(
    expect.objectContaining({ type: "image/png", size: 8 }),
  );
});
