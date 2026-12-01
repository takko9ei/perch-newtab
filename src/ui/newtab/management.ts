import type { Command } from "../../domain/commands";
import type { Category, StateResult } from "../../domain/state";
import { displayCategoryOptions } from "../shared/categories";

type BatchAdd = Extract<Command, { type: "add-bookmarks" }>;

export function createManagement(
  groups: HTMLElement,
  status: HTMLElement,
  execute: (command: Command) => Promise<StateResult>,
  render: () => void,
) {
  const toggle = document.querySelector<HTMLButtonElement>("#manage-toggle")!;
  const browse = document.querySelector<HTMLElement>("#browse-actions")!;
  const toolbar = document.querySelector<HTMLElement>("#manage-tools")!;
  const all = document.querySelector<HTMLInputElement>("#select-all")!;
  const allLabel = document.querySelector("#select-all-label")!;
  const count = document.querySelector("#selection-count")!;
  const target = document.querySelector<HTMLSelectElement>("#move-to")!;
  const move = document.querySelector<HTMLButtonElement>("#move-selected")!;
  const remove = document.querySelector<HTMLButtonElement>("#delete-selected")!;
  const add = document.querySelector<HTMLButtonElement>("#add-many")!;
  const deletion = document.querySelector<HTMLDialogElement>("#bulk-delete")!;
  const deleteForm =
    document.querySelector<HTMLFormElement>("#bulk-delete-form")!;
  const deleteMessage = document.querySelector("#bulk-delete-message")!;
  const deleteStatus = document.querySelector("#bulk-delete-status")!;
  const cancelDelete = document.querySelector<HTMLButtonElement>(
    "#bulk-delete-cancel",
  )!;
  const confirmDelete = document.querySelector<HTMLButtonElement>(
    "#bulk-delete-confirm",
  )!;
  const addition = document.querySelector<HTMLDialogElement>("#bulk-add")!;
  const addForm = document.querySelector<HTMLFormElement>("#bulk-add-form")!;
  const linksField = document.querySelector<HTMLElement>("#bulk-links-field")!;
  const links = document.querySelector<HTMLTextAreaElement>("#bulk-links")!;
  const addStatus = document.querySelector("#bulk-add-status")!;
  const issues = document.querySelector<HTMLElement>("#bulk-issues")!;
  const addClose =
    document.querySelector<HTMLButtonElement>("#bulk-add-close")!;
  const addApply =
    document.querySelector<HTMLButtonElement>("#bulk-add-apply")!;
  const selected = new Set<string>();
  let active = new URLSearchParams(location.search).has("manage");
  let visible: string[] = [];
  let busy = false;
  let deleteIds: string[] = [];
  let rows: BatchAdd["rows"] = [];
  let mode: BatchAdd["mode"] = "review";

  if (active) history.replaceState(null, "", location.pathname);

  function showMode() {
    toolbar.hidden = !active;
    browse.hidden = active;
    toggle.textContent = active ? "退出管理" : "管理收藏";
    toggle.setAttribute("aria-expanded", String(active));
  }

  function updateControls() {
    const size = selected.size;
    all.checked = visible.length > 0 && size === visible.length;
    all.indeterminate = size > 0 && size < visible.length;
    all.disabled = busy || visible.length === 0;
    count.textContent = `已选 ${size} 项`;
    move.disabled = target.disabled = remove.disabled = busy || size === 0;
    toggle.disabled = add.disabled = busy;
  }

  function setDeleteBusy(value: boolean) {
    busy = cancelDelete.disabled = confirmDelete.disabled = value;
    updateControls();
  }

  function resetReview() {
    rows = [];
    mode = "review";
    addStatus.textContent = "";
    issues.replaceChildren();
    issues.hidden = true;
    addApply.textContent = "检查链接";
    addApply.disabled = false;
  }

  showMode();
  toggle.addEventListener("click", () => {
    active = !active;
    selected.clear();
    status.textContent = "";
    showMode();
    render();
  });

  groups.addEventListener("change", (event) => {
    if (!active || !(event.target instanceof HTMLInputElement)) return;
    const id =
      event.target.closest<HTMLElement>("[data-bookmark-id]")?.dataset
        .bookmarkId;
    if (!id) return;
    if (event.target.checked) selected.add(id);
    else selected.delete(id);
    updateControls();
  });

  all.addEventListener("change", () => {
    selected.clear();
    if (all.checked) visible.forEach((id) => selected.add(id));
    render();
  });

  move.addEventListener("click", async () => {
    busy = true;
    updateControls();
    const result = await execute({
      type: "move-bookmarks",
      ids: [...selected],
      categoryId: target.value || null,
    });
    busy = false;
    updateControls();
    status.textContent = result.ok
      ? "已将所选收藏归入目标分类。"
      : result.message;
    if (document.activeElement === document.body && !move.disabled)
      move.focus();
  });

  remove.addEventListener("click", () => {
    deleteIds = [...selected];
    deleteMessage.textContent = `确定删除这 ${deleteIds.length} 条收藏吗？此操作无法撤销。`;
    deleteStatus.textContent = "";
    deletion.showModal();
  });

  cancelDelete.addEventListener("click", () => deletion.close());
  deleteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    setDeleteBusy(true);
    const result = await execute({ type: "delete-bookmarks", ids: deleteIds });
    setDeleteBusy(false);
    if (!result.ok) {
      deleteStatus.textContent = result.message;
      cancelDelete.focus();
      return;
    }
    status.textContent = `已删除 ${deleteIds.length} 条收藏。`;
    deletion.close();
    (all.disabled ? add : all).focus();
  });

  add.addEventListener("click", () => {
    links.value = "";
    linksField.hidden = false;
    addApply.hidden = false;
    addClose.textContent = "取消";
    resetReview();
    addition.showModal();
  });
  links.addEventListener("input", resetReview);
  addClose.addEventListener("click", () => addition.close());

  for (const dialog of [addition, deletion]) {
    dialog.addEventListener("cancel", (event) => {
      if (busy) event.preventDefault();
    });
  }

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || addApply.hidden || addApply.disabled) return;
    if (!links.value.trim()) {
      addStatus.textContent = "请输入至少一行链接。";
      links.focus();
      return;
    }
    if (mode === "review") {
      rows = links.value
        .split(/\r\n?|\n/u)
        .map((text) => ({ id: crypto.randomUUID(), text }));
    }
    busy = links.disabled = addApply.disabled = addClose.disabled = true;
    updateControls();
    const result = await execute({ type: "add-bookmarks", rows, mode });
    busy = links.disabled = addApply.disabled = addClose.disabled = false;
    updateControls();
    if (!result.ok || !result.batch) {
      addStatus.textContent = result.ok ? "暂时无法检查链接。" : result.message;
      addApply.focus();
      return;
    }

    const { addedCount, issues: report, validCount } = result.batch;
    issues.replaceChildren(
      ...report.map(({ line, message }) => {
        const item = document.createElement("li");
        item.textContent = `第 ${line} 行：${message}`;
        return item;
      }),
    );
    issues.hidden = report.length === 0;
    if (addedCount) {
      addStatus.textContent =
        status.textContent = `已添加 ${addedCount} 条收藏。`;
      linksField.hidden = addApply.hidden = true;
      addClose.textContent = "完成";
      addClose.focus();
      return;
    }

    const duplicates = report.some(({ kind }) => kind === "duplicate");
    mode = duplicates ? "skip-duplicates" : "add";
    addStatus.textContent = validCount
      ? `可添加 ${validCount} 条链接。`
      : "没有可添加的链接。";
    addApply.textContent = duplicates ? "跳过重复并添加" : "添加有效链接";
    addApply.disabled = validCount === 0;
    (addApply.disabled ? links : addApply).focus();
  });

  return {
    get selection(): ReadonlySet<string> | undefined {
      return active ? selected : undefined;
    },
    updateCategories(categories: Category[]) {
      displayCategoryOptions(target, categories);
      if (!busy) toggle.disabled = false;
    },
    updateVisible(ids: string[], filtered: boolean) {
      if (!active) return;
      visible = ids;
      const available = new Set(ids);
      for (const id of selected) {
        if (!available.has(id)) selected.delete(id);
      }
      allLabel.textContent = filtered ? "全选结果" : "全选";
      updateControls();
    },
  };
}
