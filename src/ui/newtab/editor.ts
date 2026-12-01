import type { Command, Position } from "../../domain/commands";
import {
  canDecodeIcon,
  makeCustomIcon,
  maxIconBytes,
} from "../../domain/custom-icon";
import type { CustomIcon } from "../../domain/custom-icon";
import {
  maxCategoryNameLength,
  maxTitleLength,
  maxUrlLength,
} from "../../domain/state";
import type {
  Bookmark,
  Category,
  PerchState,
  StateResult,
} from "../../domain/state";
import { displayCategoryOptions } from "../shared/categories";
import { displaySiteIcon } from "../shared/site-icon";

type Selection =
  | { kind: "bookmark"; original: Bookmark | null }
  | { kind: "category"; original: Category | null };

export function createEditor(
  getState: () => PerchState | undefined,
  execute: (command: Command) => Promise<StateResult>,
  restoreFocus: (key: string | undefined, kind: Selection["kind"]) => void,
) {
  const dialog = document.querySelector<HTMLDialogElement>("#editor")!;
  const heading = document.querySelector("#editor-title")!;
  const form = document.querySelector<HTMLFormElement>("#editor-form")!;
  const removeForm = document.querySelector<HTMLFormElement>("#remove-form")!;
  const nameLabel = document.querySelector("#name-label")!;
  const name = document.querySelector<HTMLInputElement>("#name")!;
  const bookmarkFields =
    document.querySelector<HTMLElement>("#bookmark-fields")!;
  const url = document.querySelector<HTMLInputElement>("#url")!;
  const category = document.querySelector<HTMLSelectElement>("#category")!;
  const iconPreview = document.querySelector<HTMLElement>("#editor-icon")!;
  const iconFile = document.querySelector<HTMLInputElement>("#custom-icon")!;
  const resetIcon = document.querySelector<HTMLButtonElement>("#reset-icon")!;
  const orderTools = document.querySelector<HTMLElement>("#order-tools")!;
  const up = document.querySelector<HTMLButtonElement>("#move-up")!;
  const down = document.querySelector<HTMLButtonElement>("#move-down")!;
  const save = document.querySelector<HTMLButtonElement>("#save")!;
  const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
  const remove = document.querySelector<HTMLButtonElement>("#remove")!;
  const back = document.querySelector<HTMLButtonElement>("#back")!;
  const confirmRemove =
    document.querySelector<HTMLButtonElement>("#confirm-remove")!;
  const removeMessage = document.querySelector("#remove-message")!;
  const status = document.querySelector("#editor-status")!;
  const removeStatus = document.querySelector("#remove-status")!;
  let selection: Selection | undefined;
  let sourceKey: string | undefined;
  let busy = false;
  let iconOverride: CustomIcon | null | undefined;

  url.maxLength = maxUrlLength;

  function updateCategories(selected: string) {
    displayCategoryOptions(category, getState()?.categories ?? [], selected);
  }

  function orderedItems() {
    const state = getState();
    if (!state || !selection?.original) return [];
    if (selection.kind === "category") return state.categories;
    const current = state.bookmarks.find(
      ({ id }) => id === selection?.original?.id,
    );
    if (!current) return [];
    return state.bookmarks.filter(
      ({ categoryId }) => categoryId === current.categoryId,
    );
  }

  function orderAnchor(direction: -1 | 1) {
    const items = orderedItems();
    const index = items.findIndex(({ id }) => id === selection?.original?.id);
    return index < 0 ? undefined : items[index + direction];
  }

  function update() {
    if (selection?.kind === "bookmark" && dialog.open) {
      updateCategories(category.value);
    }
    if (!busy) {
      const focused = document.activeElement;
      up.disabled = !orderAnchor(-1);
      down.disabled = !orderAnchor(1);
      if (
        (focused === up && up.disabled) ||
        (focused === down && down.disabled)
      ) {
        if (!up.disabled) up.focus();
        else if (!down.disabled) down.focus();
        else name.focus();
      }
    }
    resetIcon.disabled = busy || !currentIcon();
  }

  function currentIcon() {
    if (iconOverride !== undefined) return iconOverride ?? undefined;
    return selection?.kind === "bookmark"
      ? selection.original?.icon
      : undefined;
  }

  function previewIcon() {
    if (selection?.kind === "bookmark") {
      displaySiteIcon(iconPreview, {
        title: name.value,
        url: url.value,
        icon: currentIcon(),
      });
    }
  }

  function editHeading(): string {
    if (selection?.kind === "category") {
      return selection.original ? "编辑分类" : "新建分类";
    }
    return selection?.original ? "编辑收藏" : "添加收藏";
  }

  function open(next: Selection, trigger: HTMLButtonElement) {
    selection = next;
    sourceKey = trigger.dataset.focusKey;
    const isBookmark = next.kind === "bookmark";
    heading.textContent = editHeading();
    nameLabel.textContent = isBookmark ? "标题" : "分类名称";
    name.maxLength = isBookmark ? maxTitleLength : maxCategoryNameLength;
    name.value =
      (isBookmark ? next.original?.title : next.original?.name) ?? "";
    bookmarkFields.hidden = !isBookmark;
    url.disabled = !isBookmark;
    url.value = isBookmark ? (next.original?.url ?? "") : "";
    iconOverride = undefined;
    iconFile.value = "";
    previewIcon();
    if (isBookmark) updateCategories(next.original?.categoryId ?? "");
    orderTools.hidden = !next.original;
    remove.hidden = !next.original;
    form.hidden = false;
    removeForm.hidden = true;
    status.textContent = "";
    removeStatus.textContent = "";
    dialog.showModal();
    update();
  }

  function setBusy(value: boolean) {
    busy = value;
    name.readOnly = value;
    url.readOnly = value;
    category.disabled = value;
    iconFile.disabled = value;
    for (const button of [save, cancel, remove, back, confirmRemove]) {
      button.disabled = value;
    }
    for (const button of [up, down]) {
      if (value) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
    }
    update();
  }

  function restoreControl(focused: Element | null) {
    if (
      !dialog.open ||
      (document.activeElement !== document.body &&
        document.activeElement !== dialog)
    ) {
      return;
    }
    if (focused instanceof HTMLElement && dialog.contains(focused)) {
      focused.focus();
    }
  }

  async function run(command: Command, closeOnSuccess: boolean) {
    const focused = document.activeElement;
    const feedback = removeForm.hidden ? status : removeStatus;
    feedback.textContent = "正在保存…";
    setBusy(true);
    const result = await execute(command);
    setBusy(false);
    if (!result.ok) {
      feedback.textContent = result.message;
    } else if (closeOnSuccess) {
      dialog.close();
    } else {
      feedback.textContent = "已更新顺序。";
    }
    restoreControl(focused);
  }

  function saveCommand(current: Selection): Command | undefined {
    if (current.kind === "category") {
      if (!current.original) {
        return {
          type: "add-category",
          id: crypto.randomUUID(),
          name: name.value,
        };
      }
      if (name.value.trim() !== current.original.name.trim()) {
        return {
          type: "rename-category",
          id: current.original.id,
          name: name.value,
        };
      }
      return;
    }

    const categoryId = category.value || null;
    if (!current.original) {
      return {
        type: "add-bookmark",
        bookmark: {
          id: crypto.randomUUID(),
          title: name.value,
          url: url.value,
          categoryId,
          ...(iconOverride && { icon: iconOverride }),
        },
      };
    }

    const changes: Extract<Command, { type: "edit-bookmark" }>["changes"] = {};
    if (name.value.trim() !== current.original.title.trim())
      changes.title = name.value;
    if (url.value.trim() !== current.original.url.trim())
      changes.url = url.value;
    if (categoryId !== current.original.categoryId)
      changes.categoryId = categoryId;
    if (iconOverride !== undefined) changes.icon = iconOverride;
    if (Object.keys(changes).length) {
      return { type: "edit-bookmark", id: current.original.id, changes };
    }
  }

  function move(direction: -1 | 1) {
    const id = selection?.original?.id;
    const anchor = orderAnchor(direction);
    if (busy || !id || !anchor) return;
    const position: Position = {
      id: anchor.id,
      side: direction === -1 ? "before" : "after",
    };

    if (selection?.kind === "category") {
      void run({ type: "move-category", id, position }, false);
    } else if ("categoryId" in anchor) {
      void run(
        {
          type: "move-bookmark",
          id,
          categoryId: anchor.categoryId,
          position,
        },
        false,
      );
    }
  }

  up.addEventListener("click", () => move(-1));
  down.addEventListener("click", () => move(1));
  name.addEventListener("change", previewIcon);
  url.addEventListener("change", previewIcon);
  resetIcon.addEventListener("click", () => {
    if (document.activeElement === resetIcon) iconFile.focus();
    iconOverride = null;
    iconFile.value = "";
    previewIcon();
    update();
    status.textContent = "保存后将恢复默认图标。";
  });
  iconFile.addEventListener("change", async () => {
    const file = iconFile.files?.[0];
    if (!file) return;
    const focused = document.activeElement;
    iconFile.value = "";
    setBusy(true);
    try {
      const icon =
        file.size <= maxIconBytes &&
        makeCustomIcon(new Uint8Array(await file.arrayBuffer()));
      if (!icon || !(await canDecodeIcon(icon))) {
        status.textContent =
          "请选择 256 KB 以内且可读取的 PNG、JPEG 或 WebP 图片。";
        return;
      }
      iconOverride = icon;
      previewIcon();
      status.textContent = `已选择「${file.name}」，保存后生效。`;
    } catch {
      status.textContent = "无法读取图标文件，请重新选择。";
    } finally {
      setBusy(false);
      restoreControl(focused);
    }
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const focused = document.activeElement;
    if (
      selection &&
      (!focused || focused === document.body || dialog.contains(focused))
    ) {
      restoreFocus(sourceKey, selection.kind);
    }
    selection = undefined;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !selection) return;
    const command = saveCommand(selection);
    if (command) void run(command, true);
    else dialog.close();
  });
  remove.addEventListener("click", () => {
    if (!selection?.original) return;
    const isCategory = selection.kind === "category";
    heading.textContent = isCategory ? "删除分类" : "删除收藏";
    removeMessage.textContent =
      selection.kind === "category"
        ? `删除「${selection.original.name}」？其中的收藏将移入「未分类」。`
        : `删除「${selection.original.title}」？`;
    removeStatus.textContent = "";
    form.hidden = true;
    removeForm.hidden = false;
    back.focus();
  });
  back.addEventListener("click", () => {
    heading.textContent = editHeading();
    removeForm.hidden = true;
    form.hidden = false;
    remove.focus();
  });
  removeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !selection?.original) return;
    const id = selection.original.id;
    void run(
      selection.kind === "category"
        ? { type: "delete-category", id }
        : { type: "delete-bookmark", id },
      true,
    );
  });

  return { open, update };
}
