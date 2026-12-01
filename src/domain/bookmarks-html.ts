import { parse } from "parse5";
import type { DefaultTreeAdapterTypes as Html } from "parse5";
import {
  isText,
  maxCategoryNameLength,
  maxTitleLength,
  parseBookmarkUrl,
  PerchError,
} from "./state";
import type { Bookmark } from "./state";

interface Folder {
  name: string | null;
  pending?: string;
}

function isElement(node: Html.ChildNode): node is Html.Element {
  return (
    "tagName" in node && node.namespaceURI === "http://www.w3.org/1999/xhtml"
  );
}

function textOf(element: Html.Element): string {
  const nodes = element.childNodes.slice().reverse();
  const parts: string[] = [];
  while (nodes.length) {
    const node = nodes.pop()!;
    if ("value" in node) parts.push(node.value);
    if (
      isElement(node) &&
      node.tagName !== "script" &&
      node.tagName !== "style"
    ) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) {
        nodes.push(node.childNodes[i]);
      }
    }
  }
  return parts.join("").trim();
}

export function parseBookmarksHtml(text: string) {
  // parse5 builds a data tree in the worker without loading any HTML resources.
  const document = parse(text);
  const html = document.childNodes
    .filter(isElement)
    .find(({ tagName }) => tagName === "html");
  const body = html?.childNodes
    .filter(isElement)
    .find(({ tagName }) => tagName === "body");
  const lists = body?.childNodes
    .filter(isElement)
    .filter(({ tagName }) => tagName === "dl");
  if (
    !lists?.length ||
    !document.childNodes.some(
      (node) => "name" in node && node.name === "netscape-bookmark-file-1",
    )
  ) {
    throw new PerchError(
      "invalid-input",
      "请选择 Chrome 导出的书签 HTML 文件。",
    );
  }

  const folders = new Set<string>();
  const bookmarks: Omit<Bookmark, "id">[] = [];
  let failed = 0;
  const frames: { nodes: Iterator<Html.ChildNode>; folder: Folder }[] = [
    { nodes: lists.values(), folder: { name: null } },
  ];
  while (frames.length) {
    const { nodes, folder } = frames[frames.length - 1];
    const next = nodes.next();
    if (next.done) {
      frames.pop();
      continue;
    }
    const node = next.value;
    if (!isElement(node)) continue;

    switch (node.tagName) {
      case "dt":
        folder.pending = undefined;
        frames.push({ nodes: node.childNodes.values(), folder });
        break;
      case "h3":
        folder.pending = textOf(node).slice(0, maxCategoryNameLength).trimEnd();
        break;
      case "dl": {
        const name = folder.pending || folder.name;
        folder.pending = undefined;
        if (name) folders.add(name);
        frames.push({ nodes: node.childNodes.values(), folder: { name } });
        break;
      }
      case "a": {
        folder.pending = undefined;
        const url = parseBookmarkUrl(
          node.attrs.find(({ name }) => name === "href")?.value,
        );
        const title = textOf(node);
        if (url && isText(title, maxTitleLength)) {
          bookmarks.push({ title, url: url.href, categoryId: folder.name });
        } else {
          failed++;
        }
        break;
      }
    }
  }
  return { folders: [...folders], bookmarks, failed };
}
