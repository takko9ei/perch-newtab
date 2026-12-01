import { stateClient } from "../../chrome/state-api";
import { maxBackupBytes, serializeBackup } from "../../domain/backup";
import type { Command } from "../../domain/commands";
import { PerchError, stateFailure } from "../../domain/state";
import type { StateResult } from "../../domain/state";

export function attachDataTools(
  execute: (command: Command) => Promise<StateResult>,
  waitForLayout: () => Promise<void>,
) {
  const open = document.querySelector<HTMLButtonElement>("#data-tools")!;
  const dialog = document.querySelector<HTMLDialogElement>("#data-dialog")!;
  const exportButton =
    document.querySelector<HTMLButtonElement>("#export-backup")!;
  const form = document.querySelector<HTMLFormElement>("#import-backup")!;
  const format = document.querySelector<HTMLSelectElement>("#import-format")!;
  const file = document.querySelector<HTMLInputElement>("#import-file")!;
  const confirm = document.querySelector<HTMLButtonElement>("#confirm-import")!;
  const close = document.querySelector<HTMLButtonElement>("#close-data")!;
  const status = document.querySelector<HTMLElement>("#data-status")!;
  let busy = false;

  function setBusy(value: boolean) {
    busy = value;
    exportButton.disabled =
      format.disabled =
      file.disabled =
      close.disabled =
        value;
    confirm.disabled = value || !file.files?.length;
  }

  function resetFile() {
    file.value = "";
    file.accept =
      format.value === "html"
        ? ".html,.htm,text/html"
        : ".json,application/json";
    confirm.disabled = true;
    status.textContent = "";
  }

  function restoreControl(control: HTMLElement) {
    if (
      document.activeElement === document.body ||
      document.activeElement === dialog
    ) {
      control.focus();
    }
  }

  open.addEventListener("click", () => {
    format.value = "json";
    resetFile();
    dialog.showModal();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  format.addEventListener("change", resetFile);
  file.addEventListener("change", () => {
    confirm.disabled = !file.files?.length;
    status.textContent = "";
  });

  exportButton.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    status.textContent = "正在检查并导出备份…";
    try {
      await waitForLayout();
      const result = await stateClient.read();
      if (!result.ok) throw new PerchError(result.code, result.message);
      const json = await serializeBackup(result.state);
      const url = URL.createObjectURL(
        new Blob([json], { type: "application/json" }),
      );
      const download = document.createElement("a");
      download.download = `perch-newtab-${new Date().toISOString().slice(0, 10)}.json`;
      download.href = url;
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = "JSON 备份已生成，下载已开始。";
    } catch (error) {
      status.textContent = `导出失败。${stateFailure(error).message}`;
    } finally {
      setBusy(false);
      restoreControl(exportButton);
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const selected = file.files?.[0];
    if (busy || !selected) return;
    if (selected.size > maxBackupBytes) {
      status.textContent = "导入失败。文件须在 10 MB 以内。";
      return;
    }

    setBusy(true);
    status.textContent = "正在检查并导入文件…";
    try {
      await waitForLayout();
      const result = await execute({
        type: "import-backup",
        format: format.value === "html" ? "html" : "json",
        text: await readBackupFile(selected),
      });
      if (!result.ok) throw new PerchError(result.code, result.message);
      if (!result.importReport) throw new Error("Missing import report");
      const { imported, skipped, failed, categoriesAdded } =
        result.importReport;
      file.value = "";
      status.textContent = `已导入 ${imported} 条收藏，跳过 ${skipped} 条重复网址，${failed} 条无效记录未导入。新增 ${categoriesAdded} 个分类。`;
    } catch (error) {
      status.textContent = `导入失败，现有收藏已保留。${stateFailure(error).message}`;
    } finally {
      setBusy(false);
      restoreControl(confirm.disabled ? file : confirm);
    }
  });
}

async function readBackupFile(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new PerchError("invalid-input", "请选择 UTF-8 编码的备份文件。");
  }
}
