import { stateClient } from "../../chrome/state-api";
import type { Command } from "../../domain/commands";
import { stateFailure } from "../../domain/state";
import type { PerchState, StateResult } from "../../domain/state";
import { attachDataTools } from "./data-tools";
import { attachBookmarkDrag } from "./drag";
import { createEditor } from "./editor";
import { displayGroups, focusGroupControl, sameGroupData } from "./groups";
import { applyLayout } from "./layout";
import { createLayoutSettings } from "./layout-settings";
import { createManagement } from "./management";

const page = document.querySelector<HTMLElement>(".page")!;
const pageDate = document.querySelector<HTMLTimeElement>("#page-date")!;
const groups = document.querySelector<HTMLElement>("#groups")!;
const empty = document.querySelector<HTMLElement>("#empty")!;
const emptyMessage = document.querySelector<HTMLElement>("#empty-message")!;
const addBookmark = document.querySelector<HTMLButtonElement>("#add-bookmark")!;
const addCategory = document.querySelector<HTMLButtonElement>("#add-category")!;
const status = document.querySelector<HTMLElement>("#status")!;
const retry = document.querySelector<HTMLButtonElement>("#retry")!;
const pageTools = document.querySelector<HTMLElement>("#page-tools")!;
const searchToggle =
  document.querySelector<HTMLButtonElement>("#search-toggle")!;
const searchField = document.querySelector<HTMLElement>("#search-field")!;
const query = document.querySelector<HTMLInputElement>("#query")!;
const searchStatus = document.querySelector<HTMLElement>("#search-status")!;
let state: PerchState | undefined;
let renderAfterDrag = false;

const editor = createEditor(
  () => state,
  execute,
  (key, kind) => {
    if (key && focusGroupControl(groups, key)) return;
    (kind === "bookmark" ? addBookmark : addCategory).focus();
  },
);

const drag = attachBookmarkDrag(
  groups,
  async (command) => {
    const result = await execute(command);
    status.textContent = result.ok ? "已移动收藏。" : result.message;
  },
  () => {
    if (renderAfterDrag) render();
  },
);
const management = createManagement(groups, status, execute, render);
const layoutSettings = createLayoutSettings(
  (layout) => applyLayout(page, groups, layout),
  execute,
);
attachDataTools(execute, layoutSettings.whenSaved);

function render() {
  if (!state) return;
  if (drag.active) {
    renderAfterDrag = true;
    return;
  }
  renderAfterDrag = false;
  const visible = displayGroups(
    groups,
    empty,
    emptyMessage,
    state,
    query.value,
    management.selection,
  );
  const filtered = Boolean(query.value.trim());
  management.updateVisible(visible, filtered);
  const summary = filtered ? `找到 ${visible.length} 条收藏。` : "";
  if (searchStatus.textContent !== summary) searchStatus.textContent = summary;
}

function receive(result: StateResult) {
  if (!result.ok) {
    status.textContent = result.message;
    retry.hidden = false;
    return;
  }

  if (!retry.hidden || !state) status.textContent = "";
  retry.hidden = true;
  if (state && result.state.revision <= state.revision) return;

  const groupsChanged = !sameGroupData(state, result.state);
  state = result.state;
  layoutSettings.update(state.layout);
  addBookmark.disabled = false;
  addCategory.disabled = false;
  pageTools.hidden = false;
  if (groupsChanged) {
    management.updateCategories(state.categories);
    render();
    editor.update();
  }
}

async function execute(command: Command): Promise<StateResult> {
  const result = await stateClient.execute(command);
  if (result.ok) receive(result);
  return result;
}

async function read() {
  const result = await stateClient.read();
  if (result.ok || !state) {
    receive(result);
  } else if (!retry.hidden) {
    status.textContent = result.message;
  }
}

addBookmark.addEventListener("click", () => {
  editor.open({ kind: "bookmark", original: null }, addBookmark);
});
addCategory.addEventListener("click", () => {
  editor.open({ kind: "category", original: null }, addCategory);
});
retry.addEventListener("click", () => {
  status.textContent = "正在读取收藏…";
  void read();
});

groups.addEventListener("click", (event) => {
  if (!(event.target instanceof Element) || !state) return;
  const button = event.target.closest<HTMLButtonElement>("button");
  if (!button) return;
  const { editBookmark, editCategory } = button.dataset;
  if (editBookmark) {
    const bookmark = state.bookmarks.find(({ id }) => id === editBookmark);
    if (bookmark) editor.open({ kind: "bookmark", original: bookmark }, button);
  }
  if (editCategory) {
    const category = state.categories.find(({ id }) => id === editCategory);
    if (category) editor.open({ kind: "category", original: category }, button);
  }
});

function setSearchOpen(open: boolean) {
  searchField.hidden = !open;
  searchToggle.setAttribute("aria-expanded", String(open));
  if (open) {
    query.focus();
  } else {
    query.value = "";
    searchToggle.focus();
    render();
  }
}

searchToggle.addEventListener("click", () =>
  setSearchOpen(searchField.hasAttribute("hidden")),
);
query.addEventListener("input", render);
query.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    setSearchOpen(false);
  }
});

const today = new Date();
pageDate.dateTime = today.toISOString();
pageDate.textContent = new Intl.DateTimeFormat(document.documentElement.lang, {
  month: "long",
  day: "numeric",
  weekday: "long",
}).format(today);

status.textContent = "正在读取收藏…";
try {
  stateClient.subscribe(receive);
  void read();
} catch (error) {
  receive(stateFailure(error));
}
