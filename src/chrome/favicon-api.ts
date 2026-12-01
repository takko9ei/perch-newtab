import { binaryString } from "../domain/custom-icon";
import { isRecord, parseBookmarkUrl } from "../domain/state";
import { faviconCacheKey, readLocal, writeLocal } from "./local-storage";

const resolveRequest = "perch:resolve-favicon";
const missingPage = "https://perch-favicon.invalid/";
const maxEntries = 256;
const maxCacheBytes = 512 * 1024;
const maxFaviconBytes = 16 * 1024;
const cacheLifetime = 7 * 24 * 60 * 60 * 1000;
const pngDataUrl = /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/u;

interface CachedIcon {
  dataUrl: string;
  checkedAt: number;
}

declare const chrome: {
  runtime: {
    getURL(path: string): string;
    sendMessage(request: {
      type: typeof resolveRequest;
      url: string;
    }): Promise<unknown>;
    onMessage: {
      addListener(
        listener: (
          request: unknown,
          sender: unknown,
          sendResponse: (result: string | null) => void,
        ) => true | undefined,
      ): void;
    };
  };
};

function faviconPage(rawUrl: unknown): string | undefined {
  const page = parseBookmarkUrl(rawUrl);
  if (!page) return;
  page.hash = page.username = page.password = "";
  return page.href;
}

async function fetchFavicon(page: string): Promise<string | undefined> {
  const endpoint = new URL(chrome.runtime.getURL("/_favicon/"));
  endpoint.search = new URLSearchParams({
    pageUrl: page,
    size: "32",
    fallbackToHost: "1",
  }).toString();
  const response = await fetch(endpoint, { cache: "no-store" });
  if (!response.ok) return;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxFaviconBytes) return;
  const dataUrl = `data:image/png;base64,${btoa(binaryString(bytes))}`;
  if (pngDataUrl.test(dataUrl)) return dataUrl;
}

function isCachedIcon(value: unknown): value is CachedIcon {
  return (
    isRecord(value) &&
    typeof value.checkedAt === "number" &&
    value.checkedAt > Date.now() - cacheLifetime &&
    value.checkedAt <= Date.now() &&
    typeof value.dataUrl === "string" &&
    value.dataUrl.length <= Math.ceil(maxFaviconBytes / 3) * 4 + 22 &&
    pngDataUrl.test(value.dataUrl)
  );
}

export function listenForFaviconRequests() {
  const cache = new Map<string, CachedIcon>();
  const inFlight = new Map<string, Promise<string | undefined>>();
  const loaded = readLocal(faviconCacheKey)
    .then((value) => {
      if (!Array.isArray(value)) return;
      for (const entry of value.slice(-maxEntries)) {
        if (
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          entry[0] === faviconPage(entry[0]) &&
          isCachedIcon(entry[1])
        ) {
          cache.set(entry[0], entry[1]);
        }
      }
    })
    .catch(() => undefined);
  let flush: ReturnType<typeof setTimeout> | undefined;
  let defaultPending: Promise<string | undefined> | undefined;

  function persistSoon() {
    if (flush !== undefined) return;
    flush = setTimeout(() => {
      flush = undefined;
      for (const [url, icon] of cache) {
        if (icon.checkedAt <= Date.now() - cacheLifetime) cache.delete(url);
      }
      while (
        cache.size > maxEntries ||
        JSON.stringify([...cache]).length > maxCacheBytes
      ) {
        cache.delete(cache.keys().next().value!);
      }
      void writeLocal(faviconCacheKey, [...cache]).catch(() => undefined);
    }, 100);
  }

  function loadDefaultIcon() {
    // Chromium returns a built-in image with HTTP 200 for an unknown page.
    // Compare against a local lookup of a reserved domain in the current theme.
    return (defaultPending ??= fetchFavicon(missingPage).finally(() => {
      defaultPending = undefined;
    }));
  }

  async function resolve(url: string): Promise<string | undefined> {
    await loaded;
    const cached = cache.get(url);
    if (cached) {
      cache.delete(url);
      if (cached.checkedAt > Date.now() - cacheLifetime) {
        cache.set(url, cached);
        persistSoon();
        return cached.dataUrl;
      }
    }
    let current = inFlight.get(url);
    if (!current) {
      current = Promise.all([fetchFavicon(url), loadDefaultIcon()])
        .then(([dataUrl, defaultIcon]) => {
          if (!dataUrl || !defaultIcon || dataUrl === defaultIcon) return;
          cache.set(url, { dataUrl, checkedAt: Date.now() });
          persistSoon();
          return dataUrl;
        })
        .finally(() => inFlight.delete(url));
      inFlight.set(url, current);
    }
    return current;
  }

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (!isRecord(request) || request.type !== resolveRequest) return;
    const url = faviconPage(request.url);
    if (!url) {
      sendResponse(null);
      return;
    }
    void resolve(url).then(
      (icon) => sendResponse(icon ?? null),
      () => sendResponse(null),
    );
    return true;
  });
}

export async function readFavicon(rawUrl: string): Promise<string | undefined> {
  try {
    const url = faviconPage(rawUrl);
    if (!url) return;
    const reply = await chrome.runtime.sendMessage({
      type: resolveRequest,
      url,
    });
    if (typeof reply === "string" && pngDataUrl.test(reply)) return reply;
  } catch {
    // The caller already has a placeholder when extension storage is unavailable.
  }
}
