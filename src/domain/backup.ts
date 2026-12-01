import { verifyCustomIcons } from "./custom-icon";
import { migrate, PerchError } from "./state";
import type { PerchState } from "./state";

export const maxBackupBytes = 10 * 1024 * 1024;
export type BackupFormat = "json" | "html";

export function parseJsonBackup(text: string): PerchState {
  try {
    return migrate(JSON.parse(text.replace(/^\uFEFF/u, "")));
  } catch (error) {
    if (error instanceof PerchError && error.code === "unsupported-version") {
      throw new PerchError(
        "unsupported-version",
        "备份来自较新版本，请先更新扩展。",
      );
    }
    throw new PerchError(
      "invalid-input",
      "JSON 备份无效。请检查版本、记录、网址、分类引用、布局与图标。",
    );
  }
}

export async function serializeBackup(state: PerchState): Promise<string> {
  const snapshot = migrate(state);
  if (
    !(await verifyCustomIcons(
      snapshot.bookmarks.flatMap(({ icon }) => (icon ? [icon] : [])),
    ))
  ) {
    throw new PerchError(
      "invalid-state",
      "备份含有无法读取的自定义图标，导出已取消。",
    );
  }
  return JSON.stringify(snapshot);
}
