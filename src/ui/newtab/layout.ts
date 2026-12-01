import type { Layout } from "../../domain/layout";

export function applyLayout(
  page: HTMLElement,
  groups: HTMLElement,
  layout: Layout,
): void {
  page.style.setProperty("--page-width", `${layout.maxWidth}px`);
  groups.style.setProperty("--columns", String(layout.columns));
  groups.style.setProperty("--icon-size", `${layout.iconSize}px`);
  groups.style.setProperty("--title-size", `${layout.titleSize}px`);
  groups.dataset.displayMode = layout.displayMode;
  groups.dataset.showUrl = String(layout.showUrl);
  groups.dataset.density = layout.density;
  groups.dataset.groupLayout = layout.groupLayout;
}
