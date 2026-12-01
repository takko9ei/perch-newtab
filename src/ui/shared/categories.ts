import { uncategorized } from "../../domain/state";
import type { Category } from "../../domain/state";

export function displayCategoryOptions(
  select: HTMLSelectElement,
  categories: Category[],
  selected = select.value,
): void {
  const options = categories.map(({ id, name }) => new Option(name, id));
  if (selected && !options.some((option) => option.value === selected)) {
    options.push(new Option("分类已删除，请重新选择", selected));
  }
  select.replaceChildren(new Option(uncategorized, ""), ...options);
  select.value = selected;
}
