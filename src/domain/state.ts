import { isCustomIcon } from "./custom-icon";
import type { CustomIcon } from "./custom-icon";
import { defaultLayout, normalizeLayout } from "./layout";
import type { Layout } from "./layout";

export { defaultLayout } from "./layout";

export const schemaVersion = 1;
export const maxTitleLength = 120;
export const maxCategoryNameLength = 80;
export const maxUrlLength = 8192;

export interface Category {
  id: string;
  name: string;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  categoryId: string | null;
  icon?: CustomIcon;
}

export interface PerchState {
  schemaVersion: typeof schemaVersion;
  revision: number;
  categories: Category[];
  bookmarks: Bookmark[];
  layout: Layout;
}

export const uncategorized = "未分类";

export interface BatchReport {
  validCount: number;
  addedCount: number;
  issues: { line: number; kind: "invalid" | "duplicate"; message: string }[];
}

export interface ImportReport {
  imported: number;
  skipped: number;
  failed: number;
  categoriesAdded: number;
}

export type ErrorCode =
  | "invalid-input"
  | "duplicate"
  | "conflict"
  | "invalid-state"
  | "unsupported-version"
  | "storage-error";

export class PerchError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type StateResult =
  | {
      ok: true;
      state: PerchState;
      batch?: BatchReport;
      importReport?: ImportReport;
    }
  | { ok: false; code: ErrorCode; message: string };

export function stateFailure(
  error: unknown,
): Extract<StateResult, { ok: false }> {
  return error instanceof PerchError
    ? { ok: false, code: error.code, message: error.message }
    : {
        ok: false,
        code: "storage-error",
        message: "暂时无法访问收藏数据，请重试。",
      };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= maxLength &&
    value.trim().length > 0
  );
}

export function isId(value: unknown): value is string {
  return isText(value, 128);
}

export function parseBookmarkUrl(value: unknown): URL | null {
  if (!isText(value, maxUrlLength)) return null;

  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") &&
      url.href.length <= maxUrlLength
      ? url
      : null;
  } catch {
    return null;
  }
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function invalidState(): never {
  throw new PerchError("invalid-state", "收藏数据损坏，原始数据已保留。");
}

function validateV1(snapshot: Record<string, unknown>): PerchState {
  const { revision, categories, bookmarks, layout } = snapshot;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !Array.isArray(categories) ||
    !Array.isArray(bookmarks)
  ) {
    invalidState();
  }

  const categoryIds = new Set<string>();
  const cleanCategories: Category[] = [];
  for (const category of categories as unknown[]) {
    if (
      !isRecord(category) ||
      !isId(category.id) ||
      categoryIds.has(category.id) ||
      !isText(category.name, maxCategoryNameLength)
    ) {
      invalidState();
    }
    categoryIds.add(category.id);
    cleanCategories.push({ id: category.id, name: category.name.trim() });
  }

  const ids = new Set(categoryIds);
  const cleanBookmarks: Bookmark[] = [];
  for (const bookmark of bookmarks as unknown[]) {
    if (!isRecord(bookmark)) invalidState();
    const url = parseBookmarkUrl(bookmark.url);
    if (
      !isId(bookmark.id) ||
      ids.has(bookmark.id) ||
      !isText(bookmark.title, maxTitleLength) ||
      !url ||
      (bookmark.categoryId !== null &&
        (!isId(bookmark.categoryId) ||
          !categoryIds.has(bookmark.categoryId))) ||
      (bookmark.icon !== undefined && !isCustomIcon(bookmark.icon))
    ) {
      invalidState();
    }
    ids.add(bookmark.id);
    const { id, title, categoryId, icon } = bookmark;
    cleanBookmarks.push({
      id,
      title: title.trim(),
      url: url.href,
      categoryId,
      ...(icon && { icon: { source: icon.source, dataUrl: icon.dataUrl } }),
    });
  }

  return {
    schemaVersion,
    revision,
    categories: cleanCategories,
    bookmarks: cleanBookmarks,
    layout: normalizeLayout(layout),
  };
}

export function createDefaultState(): PerchState {
  return {
    schemaVersion,
    revision: 0,
    categories: [],
    bookmarks: [],
    layout: { ...defaultLayout },
  };
}

type Migration = (snapshot: Record<string, unknown>) => Record<string, unknown>;

// V1 is the first persisted schema. Future steps are keyed by the source version.
const migrations: Partial<Record<number, Migration>> = {};

export function migrate(snapshot: unknown): PerchState {
  if (snapshot === undefined) return createDefaultState();
  if (!isRecord(snapshot) || !isPositiveInteger(snapshot.schemaVersion)) {
    invalidState();
  }
  if (snapshot.schemaVersion > schemaVersion) {
    throw new PerchError(
      "unsupported-version",
      "收藏数据来自较新版本的扩展，原始数据已保留。",
    );
  }

  let upgraded = snapshot;
  for (
    let version = snapshot.schemaVersion;
    version < schemaVersion;
    version++
  ) {
    const step = migrations[version];
    if (!step) invalidState();
    upgraded = step(upgraded);
    if (upgraded.schemaVersion !== version + 1) invalidState();
  }
  return validateV1(upgraded);
}
