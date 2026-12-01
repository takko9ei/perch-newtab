import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { listenForFaviconRequests } from "../src/chrome/favicon-api";
import { faviconCacheKey, writeLocal } from "../src/chrome/local-storage";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("缓存达到上限时淘汰最久未使用的站点，并跳过浏览器通用图标", async () => {
  vi.useFakeTimers();
  const png = readFileSync(
    new URL("../public/icons/icon-32.png", import.meta.url),
  );
  const generic = readFileSync(
    new URL("../public/icons/icon-16.png", import.meta.url),
  );
  const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
  const url = (index: number) => `https://site-${index}.test/`;
  const entries = Array.from({ length: 256 }, (_, index) => [
    url(index),
    { dataUrl, checkedAt: Date.now() },
  ]);
  const set = vi.fn(async () => undefined);
  type Listener = (
    request: unknown,
    sender: unknown,
    reply: (value: unknown) => void,
  ) => void;
  let listener: Listener;
  vi.stubGlobal("chrome", {
    runtime: {
      getURL: (path: string) => `chrome-extension://test${path}`,
      onMessage: {
        addListener: (callback: Listener) => {
          listener = callback;
        },
      },
    },
    storage: {
      local: { get: async () => ({ [faviconCacheKey]: entries }), set },
    },
  });
  const fetchIcon = vi.fn(
    async (endpoint: URL) =>
      new Response(
        endpoint.searchParams.get("pageUrl") === url(256) ? png : generic,
      ),
  );
  vi.stubGlobal("fetch", fetchIcon);
  listenForFaviconRequests();

  const request = (address: string) =>
    new Promise((reply) =>
      listener(
        { type: "perch:resolve-favicon", url: address },
        undefined,
        reply,
      ),
    );
  await expect(request(url(0))).resolves.toBe(dataUrl);
  expect(fetchIcon).not.toHaveBeenCalled();
  await expect(request(url(256))).resolves.toBe(dataUrl);
  await expect(request(url(257))).resolves.toBeNull();
  await vi.advanceTimersByTimeAsync(100);
  expect(set).toHaveBeenCalledOnce();
  expect(set).toHaveBeenCalledWith({
    [faviconCacheKey]: [
      ...entries.slice(2),
      entries[0],
      [url(256), { dataUrl, checkedAt: Date.now() - 100 }],
    ],
  });
});

test("Chromium 总配额告警会淘汰缓存并重试写入收藏", async () => {
  const set = vi
    .fn(async () => undefined)
    .mockRejectedValueOnce(new Error("Resource::kQuotaBytes quota exceeded"));
  const remove = vi.fn(async () => undefined);
  vi.stubGlobal("chrome", {
    storage: {
      local: { get: async () => ({ [faviconCacheKey]: [] }), set, remove },
    },
  });
  const state = { revision: 1 };
  await expect(writeLocal("perchState", state)).resolves.toBeUndefined();
  expect(remove).toHaveBeenCalledWith(faviconCacheKey);
  expect(set).toHaveBeenCalledTimes(2);
  expect(set).toHaveBeenLastCalledWith({ perchState: state });
});
