import { parseBookmarkUrl, uncategorized } from "./state";
import type { Bookmark, PerchState } from "./state";

export function duplicateMessage(
  state: PerchState,
  bookmark: Bookmark,
): string {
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
