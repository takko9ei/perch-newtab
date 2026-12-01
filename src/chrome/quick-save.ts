import type { Command } from "../domain/commands";
import {
  maxTitleLength,
  parseBookmarkUrl,
  stateFailure,
} from "../domain/state";
import type { StateResult } from "../domain/state";

interface Tab {
  url?: string;
  title?: string;
  favIconUrl?: string;
}

type MenuContext =
  | "page"
  | "frame"
  | "selection"
  | "link"
  | "editable"
  | "image"
  | "video"
  | "audio";

declare const chrome: {
  runtime: {
    onInstalled: { addListener(listener: () => void): void };
    getURL(path: string): string;
  };
  contextMenus: {
    create(properties: {
      id: string;
      title: string;
      contexts: MenuContext[];
    }): void;
    onClicked: {
      addListener(
        listener: (
          info: { menuItemId: number | string; pageUrl?: string },
          tab?: Tab,
        ) => void,
      ): void;
    };
  };
  tabs: {
    query(queryInfo: { active: true; currentWindow: true }): Promise<Tab[]>;
    create(properties: { url: string }): Promise<unknown>;
  };
  windows: {
    create(properties: {
      url: string;
      type: "popup";
      width: number;
      height: number;
    }): Promise<unknown>;
  };
};

const menuId = "perch-save-page";
export const unsupportedPage = "只能收藏可访问的 HTTP 或 HTTPS 网页。";

function pageDetails(rawUrl?: string, rawTitle?: string) {
  const url = parseBookmarkUrl(rawUrl);
  if (!url) return;
  const title = (rawTitle?.trim() || url.hostname).slice(0, maxTitleLength);
  return { url: url.href, title };
}

export async function readCurrentPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const page = pageDetails(tab?.url, tab?.title);
  if (!page) return;
  const icon = tab?.favIconUrl;
  const favicon = icon?.startsWith("data:image/")
    ? icon
    : parseBookmarkUrl(icon)?.href;
  return { ...page, favicon };
}

export async function openManagement(): Promise<void> {
  await chrome.tabs.create({
    url: chrome.runtime.getURL("newtab.html?manage=1"),
  });
}

async function showMenuFeedback(message: string) {
  const feedback = new URL(chrome.runtime.getURL("popup.html"));
  feedback.hash = new URLSearchParams({ feedback: message }).toString();
  try {
    await chrome.windows.create({
      url: feedback.href,
      type: "popup",
      width: 380,
      height: 220,
    });
  } catch {
    await chrome.tabs.create({ url: feedback.href });
  }
}

export function installQuickSave(
  execute: (command: Command) => Promise<StateResult>,
): void {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
      id: menuId,
      title: "添加到新标签页收藏",
      contexts: [
        "page",
        "frame",
        "selection",
        "link",
        "editable",
        "image",
        "video",
        "audio",
      ],
    });
  });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== menuId) return;
    void (async () => {
      const page = pageDetails(tab?.url ?? info.pageUrl, tab?.title);
      if (!page) {
        await showMenuFeedback(unsupportedPage);
        return;
      }
      const result = await execute({
        type: "save-page",
        bookmark: { ...page, id: crypto.randomUUID(), categoryId: null },
      });
      if (!result.ok) await showMenuFeedback(result.message);
    })().catch((error: unknown) => console.error(stateFailure(error).message));
  });
}
