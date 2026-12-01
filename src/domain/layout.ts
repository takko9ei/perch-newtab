const displayModes = ["leading-icon", "top-icon", "text-only"] as const;
const densities = ["compact", "normal", "loose"] as const;
const groupLayouts = ["rows", "columns"] as const;

export interface Layout {
  displayMode: (typeof displayModes)[number];
  iconSize: number;
  titleSize: number;
  showUrl: boolean;
  columns: number;
  density: (typeof densities)[number];
  maxWidth: number;
  groupLayout: (typeof groupLayouts)[number];
}

export const defaultLayout: Readonly<Layout> = {
  displayMode: "leading-icon",
  iconSize: 24,
  titleSize: 15,
  showUrl: true,
  columns: 4,
  density: "normal",
  maxWidth: 1160,
  groupLayout: "rows",
};

const limits = {
  iconSize: [12, 64],
  titleSize: [12, 24],
  columns: [1, 8],
  maxWidth: [480, 2400],
} as const;

function isChoice<T>(value: unknown, choices: readonly T[]): value is T {
  return choices.some((choice) => choice === value);
}

function readNumber(value: unknown, key: keyof typeof limits): number {
  const [min, max] = limits[key];
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : defaultLayout[key];
}

export function normalizeLayout(value: unknown): Layout {
  const layout =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Partial<Record<keyof Layout, unknown>>)
      : {};
  return {
    displayMode: isChoice(layout.displayMode, displayModes)
      ? layout.displayMode
      : defaultLayout.displayMode,
    iconSize: readNumber(layout.iconSize, "iconSize"),
    titleSize: readNumber(layout.titleSize, "titleSize"),
    showUrl:
      typeof layout.showUrl === "boolean"
        ? layout.showUrl
        : defaultLayout.showUrl,
    columns: readNumber(layout.columns, "columns"),
    density: isChoice(layout.density, densities)
      ? layout.density
      : defaultLayout.density,
    maxWidth: readNumber(layout.maxWidth, "maxWidth"),
    groupLayout: isChoice(layout.groupLayout, groupLayouts)
      ? layout.groupLayout
      : defaultLayout.groupLayout,
  };
}

export function isLayout(
  value: Record<string, unknown>,
): value is Record<string, unknown> & Layout {
  return Object.entries(normalizeLayout(value)).every(
    ([key, field]) => Object.hasOwn(value, key) && value[key] === field,
  );
}
