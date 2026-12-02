import type { Bookmark, PerchState } from "../../domain/state";
import { uncategorized } from "../../domain/state";
import { prepareSiteIcon } from "../shared/site-icon";

const groupMarkerColors = [
  "var(--color-landscape-bank)",
  "var(--color-landscape-slope)",
  "var(--color-marker-clay)",
  "var(--color-landscape-ink)",
  "var(--color-marker-blue-gray)",
];

const iconLoads = new Map<Element, () => Promise<void>>();
const iconObserver = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      iconObserver.unobserve(target);
      const load = iconLoads.get(target);
      iconLoads.delete(target);
      void load?.();
    }
  },
  { rootMargin: "160px" },
);

export function sameGroupData(
  previous: PerchState | undefined,
  next: PerchState,
): boolean {
  if (
    !previous ||
    previous.categories.length !== next.categories.length ||
    previous.bookmarks.length !== next.bookmarks.length
  ) {
    return false;
  }
  return (
    previous.categories.every(({ id, name }, index) => {
      const category = next.categories[index];
      return id === category.id && name === category.name;
    }) &&
    previous.bookmarks.every(({ id, title, url, categoryId, icon }, index) => {
      const bookmark = next.bookmarks[index];
      return (
        id === bookmark.id &&
        title === bookmark.title &&
        url === bookmark.url &&
        categoryId === bookmark.categoryId &&
        icon?.dataUrl === bookmark.icon?.dataUrl
      );
    })
  );
}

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

function bookmarkItem(
  bookmark: Bookmark,
  host: string,
  selected?: ReadonlySet<string>,
): HTMLElement {
  const row = document.createElement("li");
  row.className = "bookmark";
  row.dataset.bookmarkId = bookmark.id;

  const icon = document.createElement("span");
  iconLoads.set(icon, prepareSiteIcon(icon, bookmark));
  iconObserver.observe(icon);
  const details = document.createElement("span");
  details.className = "site-details";
  details.append(
    textElement("span", "site-title", bookmark.title),
    textElement("span", "site-domain", host),
  );
  const content = document.createElement("span");
  content.className = "bookmark-content";
  content.append(icon, details);
  if (selected) {
    const label = document.createElement("label");
    label.className = "bookmark-choice";
    label.title = bookmark.url;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selected.has(bookmark.id);
    checkbox.setAttribute("aria-label", `选择收藏 ${bookmark.title}`);
    checkbox.dataset.focusKey = `select:${bookmark.id}`;
    label.append(checkbox, content);
    row.append(label);
  } else {
    const link = document.createElement("a");
    link.className = "bookmark-link";
    link.href = bookmark.url;
    link.title = bookmark.url;
    link.draggable = false;
    link.dataset.focusKey = `link:${bookmark.id}`;
    link.append(content);

    const edit = document.createElement("button");
    edit.className = "item-action";
    edit.type = "button";
    edit.title = "编辑";
    edit.setAttribute("aria-haspopup", "dialog");
    edit.setAttribute("aria-label", `编辑收藏 ${bookmark.title}`);
    edit.dataset.editBookmark = bookmark.id;
    edit.dataset.focusKey = `bookmark:${bookmark.id}`;

    const svgNamespace = "http://www.w3.org/2000/svg";
    const pencil = document.createElementNS(svgNamespace, "svg");
    pencil.setAttribute("viewBox", "0 0 24 24");
    pencil.setAttribute("aria-hidden", "true");
    const outline = document.createElementNS(svgNamespace, "path");
    outline.setAttribute(
      "d",
      "M14 5.5l4.5 4.5M4 20l1.2-5.7L16 3.5a1.4 1.4 0 0 1 2 0l2.5 2.5a1.4 1.4 0 0 1 0 2L9.7 18.8 4 20Z",
    );
    pencil.append(outline);
    edit.append(pencil);
    row.append(link, edit);
  }

  const grip = textElement("span", "drag-handle", "⠿");
  grip.title = "拖动收藏";
  grip.draggable = true;
  grip.setAttribute("aria-hidden", "true");
  row.append(grip);
  return row;
}

export function displayGroups(
  container: HTMLElement,
  empty: HTMLElement,
  emptyMessage: HTMLElement,
  state: PerchState,
  query: string,
  selected?: ReadonlySet<string>,
): string[] {
  iconObserver.disconnect();
  iconLoads.clear();
  const focused = document.activeElement;
  const focusKey =
    focused instanceof HTMLElement && container.contains(focused)
      ? focused.dataset.focusKey
      : undefined;
  const fragment = document.createDocumentFragment();
  const matches = new Map<string | null, HTMLElement[]>();
  const visible: string[] = [];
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
    items.push(bookmarkItem(bookmark, host.replace(/^www\./, ""), selected));
    matches.set(bookmark.categoryId, items);
    visible.push(bookmark.id);
  }

  const groups = [...state.categories, { id: null, name: uncategorized }];
  for (const [index, group] of groups.entries()) {
    const items = matches.get(group.id) ?? [];
    if (filter && items.length === 0) continue;

    const section = document.createElement("section");
    section.className = "group";
    section.dataset.groupId = group.id ?? "";
    section.style.setProperty(
      "--group-marker",
      groupMarkerColors[index % groupMarkerColors.length],
    );
    const header = document.createElement("header");
    header.className = "group-header";
    const heading = textElement("h2", "group-title", group.name);
    const count = textElement("span", "group-count", String(items.length));
    count.setAttribute("aria-label", `${items.length} 条收藏`);
    header.append(heading, count);
    if (group.id !== null && !selected) {
      const edit = textElement("button", "group-action", "编辑分类");
      edit.type = "button";
      edit.setAttribute("aria-haspopup", "dialog");
      edit.setAttribute("aria-label", `编辑分类 ${group.name}`);
      edit.dataset.editCategory = group.id;
      edit.dataset.focusKey = `category:${group.id}`;
      header.append(edit);
    }

    section.append(header);
    if (items.length) {
      const list = document.createElement("ul");
      list.className = "links";
      for (const item of items) list.append(item);
      section.append(list);
    } else if (state.bookmarks.length > 0) {
      section.append(textElement("p", "group-empty", "暂无收藏"));
    }
    fragment.append(section);
  }

  container.replaceChildren(fragment);
  empty.hidden = filter ? matches.size > 0 : state.bookmarks.length > 0;
  empty.toggleAttribute("data-empty-library", !filter);
  emptyMessage.textContent = filter
    ? "没有找到匹配的收藏。"
    : selected
      ? "还没有收藏。可以通过「批量添加」保存链接。"
      : "还没有收藏。点击「添加收藏」，保存你的第一个网站。";

  if (focusKey) focusGroupControl(container, focusKey);
  return visible;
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
