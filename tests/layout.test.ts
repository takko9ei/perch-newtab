import { expect, test } from "vitest";
import { applyCommand } from "../src/domain/commands";
import { defaultLayout } from "../src/domain/layout";
import type { Layout } from "../src/domain/layout";
import { createDefaultState, migrate } from "../src/domain/state";

const custom: Layout = {
  displayMode: "text-only",
  iconSize: 36,
  titleSize: 18,
  showUrl: false,
  columns: 2,
  density: "compact",
  maxWidth: 1050,
  groupLayout: "columns",
};

test.each([
  ["displayMode", "bad"],
  ["iconSize", 0],
  ["iconSize", 65],
  ["titleSize", 11],
  ["titleSize", 15.5],
  ["showUrl", "false"],
  ["columns", -1],
  ["columns", 9],
  ["density", null],
  ["maxWidth", 200],
  ["maxWidth", Number.MAX_SAFE_INTEGER],
  ["groupLayout", []],
] as const)("读取快照时只将无效的 %s 回落到默认值", (field, value) => {
  const state = { ...createDefaultState(), revision: 3, layout: custom };
  expect(migrate({ ...state, layout: { ...custom, [field]: value } })).toEqual({
    ...state,
    layout: { ...custom, [field]: defaultLayout[field] },
  });
});

test("缺少布局时使用默认值，有效的自定义值继续保留", () => {
  const snapshot = createDefaultState();
  expect(migrate({ ...snapshot, layout: undefined })).toEqual(snapshot);
  expect(migrate({ ...snapshot, layout: [] })).toEqual(snapshot);
  expect(
    migrate({ ...snapshot, layout: { columns: 1, unexpected: true } }).layout,
  ).toEqual({ ...defaultLayout, columns: 1 });
  expect(migrate({ ...snapshot, layout: custom }).layout).toEqual(custom);
});

test("布局命令只更新指定字段，并拒绝未知或无效的设置", () => {
  const before = { ...createDefaultState(), layout: custom };
  const update = (changes: unknown) =>
    applyCommand(before, { type: "update-layout", changes });

  expect(update({ density: "loose" }).layout).toEqual({
    ...custom,
    density: "loose",
  });
  for (const changes of [
    { columns: 0 },
    { showUrl: undefined },
    { extra: true },
  ]) {
    expect(() => update(changes)).toThrow(
      expect.objectContaining({ code: "invalid-input" }),
    );
  }
});
