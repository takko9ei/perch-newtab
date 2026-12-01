import {
  isId,
  isLayout,
  isRecord,
  isText,
  maxCategoryNameLength,
  maxTitleLength,
  migrate,
  parseBookmarkUrl,
  PerchError,
  uncategorized,
} from "./state";
import type { BatchReport, Bookmark, Layout, PerchState } from "./state";

export type Position = { id: string; side: "before" | "after" } | null;

export type Command =
  | { type: "add-bookmark"; bookmark: Bookmark }
  | { type: "save-page"; bookmark: Bookmark }
  | { type: "delete-bookmarks"; ids: string[] }
  | {
      type: "move-bookmarks";
      ids: string[];
      categoryId: Bookmark["categoryId"];
    }
  | {
      type: "add-bookmarks";
      rows: { id: string; text: string }[];
      mode: "review" | "add" | "skip-duplicates";
    }
  | {
      type: "edit-bookmark";
      id: string;
      changes: Partial<Omit<Bookmark, "id">>;
    }
  | { type: "delete-bookmark"; id: string }
  | {
      type: "move-bookmark";
      id: string;
      categoryId: Bookmark["categoryId"];
      position: Position;
    }
  | { type: "add-category"; id: string; name: string }
  | { type: "rename-category"; id: string; name: string }
  | { type: "delete-category"; id: string }
  | { type: "move-category"; id: string; position: Position }
  | { type: "set-layout"; layout: Layout };

function invalidCommand(): never {
  throw new PerchError("invalid-input", "操作内容无效。");
}

function conflict(message: string): never {
  throw new PerchError("conflict", message);
}

function readId(value: unknown): string {
  if (!isId(value)) invalidCommand();
  return value;
}

function readCategoryId(state: PerchState, value: unknown): string | null {
  if (value === null) return null;
  const id = readId(value);
  if (!state.categories.some((category) => category.id === id)) {
    conflict("分类已不存在，请重新选择。");
  }
  return id;
}

function readText(value: unknown, maxLength: number, label: string): string {
  if (!isText(value, maxLength)) {
    throw new PerchError(
      "invalid-input",
      `${label}须包含 1 至 ${maxLength} 个字符。`,
    );
  }
  return value.trim();
}

function readUrl(value: unknown): URL {
  const url = parseBookmarkUrl(value);
  if (!url) {
    throw new PerchError("invalid-input", "请输入有效的 HTTP 或 HTTPS 链接。");
  }
  return url;
}

function duplicateMessage(state: PerchState, bookmark: Bookmark): string {
  const category = state.categories.find(
    ({ id }) => id === bookmark.categoryId,
  );
  return `已收藏「${bookmark.title}」（分类：${category?.name ?? uncategorized}）。`;
}

export function findDuplicateMessage(
  state: PerchState,
  url: string,
): string | undefined {
  const href = parseBookmarkUrl(url)?.href;
  if (!href) return;
  const existing = state.bookmarks.find(
    (entry) => new URL(entry.url).href === href,
  );
  return existing && duplicateMessage(state, existing);
}

function selectedIds(state: PerchState, value: unknown): Set<string> {
  if (!Array.isArray(value) || value.length === 0) invalidCommand();
  const ids = new Set((value as unknown[]).map(readId));
  const available = new Set(state.bookmarks.map(({ id }) => id));
  for (const id of ids) {
    if (!available.has(id)) conflict("部分所选收藏已不存在，请重新选择。");
  }
  return ids;
}

function readBulkLink(text: string): Pick<Bookmark, "title" | "url"> {
  const parts =
    /^(.*?)\t\s*(\S.*)$/u.exec(text) ?? /^(.*?)\s+(\S+)$/u.exec(text);
  const titledUrl = parts && parseBookmarkUrl(parts[2]);
  if (titledUrl) {
    return {
      title: readText(parts[1], maxTitleLength, "标题"),
      url: titledUrl.href,
    };
  }
  const url = readUrl(text);
  return { title: url.hostname.slice(0, maxTitleLength), url: url.href };
}

function addBookmarks(state: PerchState, command: Record<string, unknown>) {
  const { rows, mode } = command;
  if (
    !Array.isArray(rows) ||
    !["review", "add", "skip-duplicates"].some((value) => mode === value)
  ) {
    invalidCommand();
  }

  const byUrl = new Map<string, { bookmark: Bookmark; saved: boolean }>();
  for (const bookmark of state.bookmarks) {
    const href = new URL(bookmark.url).href;
    if (!byUrl.has(href)) byUrl.set(href, { bookmark, saved: true });
  }
  const ids = new Set(
    [...state.categories, ...state.bookmarks].map(({ id }) => id),
  );
  const additions: Bookmark[] = [];
  const issues: BatchReport["issues"] = [];

  (rows as unknown[]).forEach((row, index) => {
    const line = index + 1;
    try {
      if (!isRecord(row) || typeof row.text !== "string") invalidCommand();
      const text = row.text.trim();
      if (!text) return;
      const id = readId(row.id);
      if (ids.has(id)) conflict("这条记录已存在。");
      const link = readBulkLink(text);
      const existing = byUrl.get(link.url);
      if (existing) {
        const message = existing.saved
          ? duplicateMessage(state, existing.bookmark)
          : `本批已有相同链接「${existing.bookmark.title}」（分类：${uncategorized}）。`;
        issues.push({ line, kind: "duplicate", message });
        return;
      }
      ids.add(id);
      const bookmark = { ...link, id, categoryId: null };
      byUrl.set(link.url, { bookmark, saved: false });
      additions.push(bookmark);
    } catch (error) {
      if (!(error instanceof PerchError)) throw error;
      issues.push({ line, kind: "invalid", message: error.message });
    }
  });

  const shouldAdd =
    mode === "skip-duplicates" ||
    (mode === "add" && !issues.some(({ kind }) => kind === "duplicate"));
  const addedCount = shouldAdd ? additions.length : 0;
  const batch = { validCount: additions.length, addedCount, issues };
  return {
    state: addedCount
      ? { ...state, bookmarks: [...state.bookmarks, ...additions] }
      : state,
    batch,
  };
}

function readPosition(value: unknown): Position {
  if (value === null) return null;
  if (!isRecord(value) || (value.side !== "before" && value.side !== "after")) {
    invalidCommand();
  }
  return { id: readId(value.id), side: value.side };
}

function requireAvailableId(state: PerchState, id: string): void {
  if (
    state.bookmarks.some((bookmark) => bookmark.id === id) ||
    state.categories.some((category) => category.id === id)
  ) {
    conflict("这条记录已存在。");
  }
}

function findItem<T extends { id: string }>(items: T[], value: unknown): T {
  const id = readId(value);
  const item = items.find((entry) => entry.id === id);
  if (!item) conflict("这条记录已不存在。");
  return item;
}

function endOfGroup<T>(items: T[], isInGroup: (entry: T) => boolean): number {
  let index = items.length - 1;
  while (index >= 0 && !isInGroup(items[index])) index--;
  return index < 0 ? items.length : index + 1;
}

function insertAtPosition<T extends { id: string }>(
  items: T[],
  item: T,
  position: Position,
  isInGroup: (entry: T) => boolean = () => true,
): T[] {
  const remaining = items.filter((entry) => entry.id !== item.id);
  if (position === null) {
    remaining.splice(endOfGroup(remaining, isInGroup), 0, item);
    return remaining;
  }

  const index = remaining.findIndex(
    (entry) => entry.id === position.id && isInGroup(entry),
  );
  if (index < 0) conflict("排序位置已变化，请重试。");
  remaining.splice(index + (position.side === "after" ? 1 : 0), 0, item);
  return remaining;
}

function changeBookmark(
  state: PerchState,
  bookmark: Bookmark,
  changes: Record<string, unknown>,
): PerchState {
  const updated = {
    ...bookmark,
    title: Object.hasOwn(changes, "title")
      ? readText(changes.title, maxTitleLength, "标题")
      : bookmark.title,
    url: Object.hasOwn(changes, "url")
      ? readUrl(changes.url).href
      : bookmark.url,
    categoryId: Object.hasOwn(changes, "categoryId")
      ? readCategoryId(state, changes.categoryId)
      : bookmark.categoryId,
  };

  const bookmarks =
    updated.categoryId === bookmark.categoryId
      ? state.bookmarks.map((entry) => (entry === bookmark ? updated : entry))
      : insertAtPosition(
          state.bookmarks,
          updated,
          null,
          (entry) => entry.categoryId === updated.categoryId,
        );

  return { ...state, bookmarks };
}

function apply(
  state: PerchState,
  command: Record<string, unknown>,
): PerchState {
  switch (command.type) {
    case "add-bookmark":
    case "save-page": {
      if (!isRecord(command.bookmark)) invalidCommand();
      const { bookmark } = command;
      const id = readId(bookmark.id);
      requireAvailableId(state, id);
      const title = readText(bookmark.title, maxTitleLength, "标题");
      const url = readUrl(bookmark.url).href;
      if (command.type === "save-page") {
        const message = findDuplicateMessage(state, url);
        if (message) throw new PerchError("duplicate", message);
      }
      return {
        ...state,
        bookmarks: [
          ...state.bookmarks,
          {
            id,
            title,
            url,
            categoryId: readCategoryId(state, bookmark.categoryId),
          },
        ],
      };
    }
    case "edit-bookmark": {
      const bookmark = findItem(state.bookmarks, command.id);
      if (!isRecord(command.changes)) invalidCommand();
      return changeBookmark(state, bookmark, command.changes);
    }
    case "delete-bookmark": {
      const bookmark = findItem(state.bookmarks, command.id);
      return {
        ...state,
        bookmarks: state.bookmarks.filter((entry) => entry !== bookmark),
      };
    }
    case "delete-bookmarks": {
      const ids = selectedIds(state, command.ids);
      return {
        ...state,
        bookmarks: state.bookmarks.filter(({ id }) => !ids.has(id)),
      };
    }
    case "move-bookmarks": {
      const ids = selectedIds(state, command.ids);
      const categoryId = readCategoryId(state, command.categoryId);
      const remaining: Bookmark[] = [];
      const moved: Bookmark[] = [];
      for (const bookmark of state.bookmarks) {
        if (bookmark.categoryId !== categoryId && ids.has(bookmark.id)) {
          moved.push({ ...bookmark, categoryId });
        } else {
          remaining.push(bookmark);
        }
      }
      if (moved.length === 0) return state;
      const index = endOfGroup(
        remaining,
        (entry) => entry.categoryId === categoryId,
      );
      return {
        ...state,
        bookmarks: [
          ...remaining.slice(0, index),
          ...moved,
          ...remaining.slice(index),
        ],
      };
    }
    case "move-bookmark": {
      const bookmark = findItem(state.bookmarks, command.id);
      const categoryId = readCategoryId(state, command.categoryId);
      const position = readPosition(command.position);
      if (position?.id === bookmark.id && categoryId === bookmark.categoryId) {
        return state;
      }
      return {
        ...state,
        bookmarks: insertAtPosition(
          state.bookmarks,
          { ...bookmark, categoryId },
          position,
          (entry) => entry.categoryId === categoryId,
        ),
      };
    }
    case "add-category": {
      const id = readId(command.id);
      requireAvailableId(state, id);
      const name = readText(command.name, maxCategoryNameLength, "分类名称");
      return { ...state, categories: [...state.categories, { id, name }] };
    }
    case "rename-category": {
      const category = findItem(state.categories, command.id);
      const name = readText(command.name, maxCategoryNameLength, "分类名称");
      return {
        ...state,
        categories: state.categories.map((entry) =>
          entry === category ? { ...entry, name } : entry,
        ),
      };
    }
    case "delete-category": {
      const category = findItem(state.categories, command.id);
      return {
        ...state,
        categories: state.categories.filter((entry) => entry !== category),
        bookmarks: state.bookmarks.map((entry) =>
          entry.categoryId === category.id
            ? { ...entry, categoryId: null }
            : entry,
        ),
      };
    }
    case "move-category": {
      const category = findItem(state.categories, command.id);
      const position = readPosition(command.position);
      if (position?.id === category.id) return state;
      return {
        ...state,
        categories: insertAtPosition(state.categories, category, position),
      };
    }
    case "set-layout":
      if (!isLayout(command.layout)) invalidCommand();
      return { ...state, layout: command.layout };
    default:
      return invalidCommand();
  }
}

export function applyCommand(state: PerchState, command: unknown): PerchState {
  return evaluateCommand(state, command).state;
}

export function evaluateCommand(
  state: PerchState,
  command: unknown,
): { state: PerchState; batch?: BatchReport } {
  if (!isRecord(command)) invalidCommand();
  if (command.type === "add-bookmarks") {
    const result = addBookmarks(state, command);
    if (result.state === state) return result;
    return {
      ...result,
      state: migrate({ ...result.state, revision: state.revision + 1 }),
    };
  }
  return {
    state: migrate({ ...apply(state, command), revision: state.revision + 1 }),
  };
}
