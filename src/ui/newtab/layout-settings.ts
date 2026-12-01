import type { Command } from "../../domain/commands";
import { defaultLayout } from "../../domain/layout";
import type { Layout } from "../../domain/layout";
import { stateFailure } from "../../domain/state";
import type { StateResult } from "../../domain/state";

export function createLayoutSettings(
  preview: (layout: Layout) => void,
  execute: (command: Command) => Promise<StateResult>,
) {
  const toggle = document.querySelector<HTMLButtonElement>("#layout-toggle")!;
  const panel = document.querySelector<HTMLElement>("#layout-settings")!;
  const reset = document.querySelector<HTMLButtonElement>("#reset-layout")!;
  const close = document.querySelector<HTMLButtonElement>("#close-layout")!;
  const status = document.querySelector<HTMLElement>("#layout-status")!;
  const displayMode = panel.querySelector<HTMLSelectElement>(
    "#layout-display-mode",
  )!;
  const iconSize = panel.querySelector<HTMLSelectElement>("#layout-icon-size")!;
  const titleSize =
    panel.querySelector<HTMLSelectElement>("#layout-title-size")!;
  const density = panel.querySelector<HTMLSelectElement>("#layout-density")!;
  const groupLayout = panel.querySelector<HTMLSelectElement>("#layout-group")!;
  const columns = panel.querySelector<HTMLSelectElement>("#layout-columns")!;
  const maxWidth = panel.querySelector<HTMLSelectElement>("#layout-max-width")!;
  const showUrl = panel.querySelector<HTMLInputElement>("#layout-show-url")!;
  const numberFields = [
    {
      key: "iconSize",
      control: iconSize,
      values: [16, 24, 32, 40, 48, 64],
      unit: " px",
    },
    {
      key: "titleSize",
      control: titleSize,
      values: [12, 13, 15, 17, 20, 24],
      unit: " px",
    },
    {
      key: "columns",
      control: columns,
      values: [1, 2, 3, 4, 5, 6, 7, 8],
      unit: " 列",
    },
    {
      key: "maxWidth",
      control: maxWidth,
      values: [720, 900, 1160, 1440, 1800, 2200],
      unit: " px",
    },
  ] as const;
  const pending: Partial<Layout>[] = [];
  let saved: Layout = defaultLayout;
  let writes = Promise.resolve();
  let saveError = "";

  function render() {
    const layout = Object.assign({}, saved, ...pending);
    preview(layout);
    displayMode.value = layout.displayMode;
    density.value = layout.density;
    groupLayout.value = layout.groupLayout;
    showUrl.checked = layout.showUrl;

    for (const { key, control, values, unit } of numberFields) {
      const value = layout[key];
      const custom = control.querySelector<HTMLOptionElement>("[data-custom]");
      if (values.some((preset) => preset === value)) {
        custom?.remove();
      } else if (!custom) {
        const option = new Option(`${value}${unit}`, String(value));
        option.dataset.custom = "";
        control.add(option);
      } else if (custom.value !== String(value)) {
        custom.text = `${value}${unit}`;
        custom.value = String(value);
      }
      control.value = String(value);
    }

    const hideIcon = layout.displayMode === "text-only";
    const singleColumn = layout.groupLayout === "columns";
    if (hideIcon && document.activeElement === iconSize) displayMode.focus();
    if (singleColumn && document.activeElement === columns) groupLayout.focus();
    iconSize.disabled = hideIcon;
    columns.disabled = singleColumn;
  }

  function save(changes: Partial<Layout>) {
    if (pending.length === 0) saveError = "";
    pending.push(changes);
    render();
    status.textContent = "正在保存布局…";
    writes = writes.then(async () => {
      const result = await execute({ type: "update-layout", changes }).catch(
        stateFailure,
      );
      if (!result.ok) saveError = result.message;
      pending.shift();
      render();
      if (pending.length === 0) {
        status.textContent = saveError
          ? `有布局设置未能保存。${saveError}`
          : "布局已保存。";
      }
    });
  }

  function setOpen(open: boolean) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    (open ? displayMode : toggle).focus();
  }

  displayMode.addEventListener("change", () =>
    save({ displayMode: displayMode.value as Layout["displayMode"] }),
  );
  density.addEventListener("change", () =>
    save({ density: density.value as Layout["density"] }),
  );
  groupLayout.addEventListener("change", () =>
    save({ groupLayout: groupLayout.value as Layout["groupLayout"] }),
  );
  showUrl.addEventListener("change", () => save({ showUrl: showUrl.checked }));
  for (const { key, control, values, unit } of numberFields) {
    for (const value of values)
      control.add(new Option(`${value}${unit}`, String(value)));
    control.addEventListener("change", () =>
      save({ [key]: Number(control.value) }),
    );
  }

  toggle.addEventListener("click", () => setOpen(panel.hasAttribute("hidden")));
  close.addEventListener("click", () => setOpen(false));
  reset.addEventListener("click", () => save(defaultLayout));
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  });

  render();
  return {
    update(layout: Layout) {
      saved = layout;
      render();
    },
    whenSaved: () => writes,
  };
}
