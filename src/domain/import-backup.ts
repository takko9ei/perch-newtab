import { parseJsonBackup } from "./backup";
import type { BackupFormat } from "./backup";
import { parseBookmarksHtml } from "./bookmarks-html";
import type { CustomIcon } from "./custom-icon";
import type { Bookmark, Category, ImportReport, PerchState } from "./state";

interface BackupContents {
  categories: Category[];
  bookmarks: (Omit<Bookmark, "id"> & { id?: string })[];
  layout?: PerchState["layout"];
  failed: number;
}

function readBackup(format: BackupFormat, text: string): BackupContents {
  if (format === "json") return { ...parseJsonBackup(text), failed: 0 };
  const { folders, bookmarks, failed } = parseBookmarksHtml(text);
  return {
    categories: folders.map((name) => ({ id: name, name })),
    bookmarks,
    failed,
  };
}

export function mergeBackup(
  state: PerchState,
  format: BackupFormat,
  text: string,
  iconsToVerify: Set<CustomIcon>,
): { state: PerchState; importReport: ImportReport } {
  const incoming = readBackup(format, text);
  const ids = new Set(
    [...state.categories, ...state.bookmarks].map(({ id }) => id),
  );
  const reserved = new Set([
    ...incoming.categories.map(({ id }) => id),
    ...incoming.bookmarks.flatMap(({ id }) => (id === undefined ? [] : [id])),
  ]);
  const urls = new Set(state.bookmarks.map(({ url }) => new URL(url).href));
  const categories: Category[] = [];
  const bookmarks: Bookmark[] = [];
  const byId = new Map(
    state.categories.map((category) => [category.id, category]),
  );
  const byName = new Map(
    state.categories.map((category) => [category.name, category]),
  );
  const categoryIds = new Map<string, string>();
  let skipped = 0;

  function newId(preferred?: string): string {
    if (preferred !== undefined && !ids.has(preferred)) {
      ids.add(preferred);
      return preferred;
    }
    let id: string;
    do {
      id = crypto.randomUUID();
    } while (ids.has(id) || reserved.has(id));
    ids.add(id);
    return id;
  }

  for (const { id, name } of incoming.categories) {
    const sameId = byId.get(id);
    const existing =
      format === "html" || (ids.has(id) && sameId?.name !== name)
        ? byName.get(name)
        : sameId;
    if (existing) {
      categoryIds.set(id, existing.id);
    } else {
      const category = { id: newId(format === "json" ? id : undefined), name };
      categories.push(category);
      byName.set(name, category);
      categoryIds.set(id, category.id);
    }
  }

  for (const { id, url, categoryId, ...fields } of incoming.bookmarks) {
    if (fields.icon) iconsToVerify.add(fields.icon);
    if (urls.has(url)) {
      skipped++;
      continue;
    }
    urls.add(url);
    bookmarks.push({
      ...fields,
      id: newId(id),
      url,
      categoryId: categoryId === null ? null : categoryIds.get(categoryId)!,
    });
  }

  const layout = incoming.layout ?? state.layout;
  const layoutChanged = Object.entries(state.layout).some(
    ([key, value]) => layout[key as keyof PerchState["layout"]] !== value,
  );
  return {
    state:
      categories.length || bookmarks.length || layoutChanged
        ? {
            ...state,
            categories: [...state.categories, ...categories],
            bookmarks: [...state.bookmarks, ...bookmarks],
            layout,
          }
        : state,
    importReport: {
      imported: bookmarks.length,
      skipped,
      failed: incoming.failed,
      categoriesAdded: categories.length,
    },
  };
}
