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
} from "./state";
import type { Bookmark, Layout, PerchState } from "./state";

export type Position = { id: string; side: "before" | "after" } | null;

export type Command =
  | { type: "add-bookmark"; bookmark: Bookmark }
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

function readUrl(value: unknown): string {
  const url = parseBookmarkUrl(value);
  if (!url) {
    throw new PerchError("invalid-input", "请输入有效的 HTTP 或 HTTPS 链接。");
  }
  return url.href;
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

function insertAtPosition<T extends { id: string }>(
  items: T[],
  item: T,
  position: Position,
  isInGroup: (entry: T) => boolean = () => true,
): T[] {
  const remaining = items.filter((entry) => entry.id !== item.id);
  if (position === null) {
    let lastIndex = remaining.length - 1;
    while (lastIndex >= 0 && !isInGroup(remaining[lastIndex])) lastIndex--;
    const index = lastIndex < 0 ? remaining.length : lastIndex + 1;
    remaining.splice(index, 0, item);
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
    url: Object.hasOwn(changes, "url") ? readUrl(changes.url) : bookmark.url,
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
    case "add-bookmark": {
      if (!isRecord(command.bookmark)) invalidCommand();
      const { bookmark } = command;
      const id = readId(bookmark.id);
      requireAvailableId(state, id);
      return {
        ...state,
        bookmarks: [
          ...state.bookmarks,
          {
            id,
            title: readText(bookmark.title, maxTitleLength, "标题"),
            url: readUrl(bookmark.url),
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
  if (!isRecord(command)) invalidCommand();
  const updated = apply(state, command);
  return migrate({ ...updated, revision: state.revision + 1 });
}
