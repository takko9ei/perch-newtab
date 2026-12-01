import type { Bookmark, PerchState } from "../../domain/state";

export const uncategorized = "未分类";

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function bookmarkItem(bookmark: Bookmark, host: string): HTMLElement {
  const row = document.createElement("li");
  row.className = "bookmark";
  row.dataset.bookmarkId = bookmark.id;

  const link = document.createElement("a");
  link.className = "bookmark-link";
  link.href = bookmark.url;
  link.title = bookmark.url;
  link.draggable = false;
  link.dataset.focusKey = `link:${bookmark.id}`;

  const initial = Array.from(host || bookmark.title)[0].toLocaleUpperCase();
  const icon = textElement("span", "site-icon", initial);
  icon.setAttribute("aria-hidden", "true");
  const details = document.createElement("span");
  details.className = "site-details";
  details.append(
    textElement("span", "site-title", bookmark.title),
    textElement("span", "site-domain", host),
  );
  link.append(icon, details);

  const edit = textElement("button", "item-action", "编辑");
  edit.type = "button";
  edit.setAttribute("aria-label", `编辑收藏 ${bookmark.title}`);
  edit.dataset.editBookmark = bookmark.id;
  edit.dataset.focusKey = `bookmark:${bookmark.id}`;

  const grip = textElement("span", "drag-handle", "⠿");
  grip.title = "拖动收藏";
  grip.draggable = true;
  grip.setAttribute("aria-hidden", "true");
  row.append(link, edit, grip);
  return row;
}

export function displayGroups(
  container: HTMLElement,
  empty: HTMLElement,
  state: PerchState,
  query: string,
): void {
  const focused = document.activeElement;
  const focusKey =
    focused instanceof HTMLElement && container.contains(focused)
      ? focused.dataset.focusKey
      : undefined;
  const fragment = document.createDocumentFragment();
  const matches = new Map<string | null, HTMLElement[]>();
  const names = new Map(state.categories.map(({ id, name }) => [id, name]));
  const filter = query.trim().toLocaleLowerCase();

  for (const bookmark of state.bookmarks) {
    const host = new URL(bookmark.url).hostname;
    const groupName = names.get(bookmark.categoryId ?? "") ?? uncategorized;
    if (
      filter &&
      ![bookmark.title, host, groupName].some((value) =>
        value.toLocaleLowerCase().includes(filter),
      )
    ) {
      continue;
    }

    const items = matches.get(bookmark.categoryId) ?? [];
    items.push(bookmarkItem(bookmark, host.replace(/^www\./, "")));
    matches.set(bookmark.categoryId, items);
  }

  const groups = [...state.categories, { id: null, name: uncategorized }];
  for (const group of groups) {
    const items = matches.get(group.id) ?? [];
    if (filter && items.length === 0) continue;

    const section = document.createElement("section");
    section.className = "group";
    section.dataset.groupId = group.id ?? "";
    const header = document.createElement("header");
    header.className = "group-header";
    const heading = textElement("h2", "group-title", group.name);
    const count = textElement("span", "group-count", String(items.length));
    count.setAttribute("aria-label", `${items.length} 条收藏`);
    header.append(heading, count);
    if (group.id !== null) {
      const edit = textElement("button", "group-action", "编辑分类");
      edit.type = "button";
      edit.setAttribute("aria-label", `编辑分类 ${group.name}`);
      edit.dataset.editCategory = group.id;
      edit.dataset.focusKey = `category:${group.id}`;
      header.append(edit);
    }

    section.append(header);
    if (items.length) {
      const list = document.createElement("ul");
      list.className = "links";
      list.append(...items);
      section.append(list);
    } else if (state.bookmarks.length > 0) {
      section.append(textElement("p", "group-empty", "暂无收藏"));
    }
    fragment.append(section);
  }

  container.replaceChildren(fragment);
  empty.hidden = filter ? matches.size > 0 : state.bookmarks.length > 0;
  empty.textContent = filter
    ? "没有找到匹配的收藏。"
    : "还没有收藏。点击「添加收藏」，保存你的第一个网站。";

  if (focusKey) focusGroupControl(container, focusKey);
}

export function focusGroupControl(
  container: HTMLElement,
  key: string,
): boolean {
  const control = container.querySelector<HTMLElement>(
    `[data-focus-key="${CSS.escape(key)}"]`,
  );
  control?.focus({ preventScroll: true });
  return Boolean(control);
}
