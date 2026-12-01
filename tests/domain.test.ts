import { expect, test } from "vitest";
import { applyCommand } from "../src/domain/commands";
import type { Command } from "../src/domain/commands";
import {
  createDefaultState,
  defaultLayout,
  migrate,
} from "../src/domain/state";

function withCommands(...commands: Command[]) {
  return commands.reduce(applyCommand, createDefaultState());
}

function bookmark(id: string, categoryId: string | null = null): Command {
  return {
    type: "add-bookmark",
    bookmark: { id, title: id, url: `https://${id}.example`, categoryId },
  };
}

test("缺少存储时创建独立的 v1 默认快照", () => {
  const first = migrate(undefined);
  expect(first).toEqual({
    schemaVersion: 1,
    revision: 0,
    categories: [],
    bookmarks: [],
    layout: {
      displayMode: "leading-icon",
      iconSize: 24,
      titleSize: 15,
      showUrl: true,
      columns: 4,
      density: "normal",
      maxWidth: 1160,
      groupLayout: "rows",
    },
  });
  first.layout.columns = 3;
  expect(migrate(undefined).layout.columns).toBe(4);
});

test("读取 v1 时保留 ID、顺序、分类关系、版本号和布局偏好", () => {
  const layout = { ...defaultLayout, columns: 3, showUrl: false };
  const existing = withCommands(
    { type: "add-category", id: "c", name: "资料" },
    bookmark("a"),
    bookmark("b", "c"),
    { type: "set-layout", layout },
  );

  expect(migrate(structuredClone(existing))).toEqual(existing);
  expect(existing.layout).toEqual(layout);
  expect(existing.revision).toBe(4);
});

test("新增收藏、按字段更新收藏和删除收藏", () => {
  const before = withCommands(bookmark("reading"));
  const edited = applyCommand(before, {
    type: "edit-bookmark",
    id: "reading",
    changes: { title: "  阅读  ", url: "http://example.net" },
  });
  expect(edited.bookmarks).toEqual([
    {
      id: "reading",
      title: "阅读",
      url: "http://example.net/",
      categoryId: null,
    },
  ]);
  expect(before.bookmarks[0].url).toBe("https://reading.example/");

  const deleted = applyCommand(edited, {
    type: "delete-bookmark",
    id: "reading",
  });
  expect(deleted.bookmarks).toEqual([]);
  expect(deleted.revision).toBe(before.revision + 2);
  expect(() =>
    applyCommand(deleted, {
      type: "edit-bookmark",
      id: "reading",
      changes: { title: "旧标签页的修改" },
    }),
  ).toThrow(expect.objectContaining({ code: "conflict" }));
});

test("新建、重命名、排序和删除分类，删除时保留收藏", () => {
  const state = withCommands(
    { type: "add-category", id: "work", name: "  工作  " },
    { type: "add-category", id: "hobby", name: "兴趣" },
    bookmark("a", "work"),
    bookmark("b", "hobby"),
    bookmark("c"),
    { type: "rename-category", id: "hobby", name: "资料" },
    {
      type: "move-category",
      id: "hobby",
      position: { id: "work", side: "before" },
    },
  );

  expect(state.categories).toEqual([
    { id: "hobby", name: "资料" },
    { id: "work", name: "工作" },
  ]);
  const deleted = applyCommand(state, { type: "delete-category", id: "work" });
  expect(deleted.categories).toEqual([{ id: "hobby", name: "资料" }]);
  expect(
    deleted.bookmarks.map(({ id, categoryId }) => [id, categoryId]),
  ).toEqual([
    ["a", null],
    ["b", "hobby"],
    ["c", null],
  ]);
});

test("收藏排序和跨分类移动保留目标组与其他组的相对顺序", () => {
  const initial = withCommands(
    { type: "add-category", id: "left", name: "甲" },
    { type: "add-category", id: "right", name: "乙" },
    { type: "add-category", id: "empty", name: "丙" },
    bookmark("a", "left"),
    bookmark("x", "right"),
    bookmark("b", "left"),
    bookmark("y", "right"),
    bookmark("z"),
  );
  const sorted = applyCommand(initial, {
    type: "move-bookmark",
    id: "b",
    categoryId: "left",
    position: { id: "a", side: "before" },
  });
  const group = (state: typeof initial, categoryId: string | null) =>
    state.bookmarks
      .filter((item) => item.categoryId === categoryId)
      .map(({ id }) => id);
  expect(group(sorted, "left")).toEqual(["b", "a"]);
  expect(group(sorted, "right")).toEqual(["x", "y"]);

  const moved = applyCommand(sorted, {
    type: "move-bookmark",
    id: "b",
    categoryId: "right",
    position: { id: "x", side: "after" },
  });
  expect(group(moved, "right")).toEqual(["x", "b", "y"]);
  const edited = applyCommand(moved, {
    type: "edit-bookmark",
    id: "a",
    changes: { categoryId: "right" },
  });
  expect(group(edited, "right")).toEqual(["x", "b", "y", "a"]);

  const uncategorized = applyCommand(edited, {
    type: "move-bookmark",
    id: "b",
    categoryId: null,
    position: null,
  });
  expect(group(uncategorized, null)).toEqual(["z", "b"]);
  const emptyGroup = applyCommand(uncategorized, {
    type: "move-bookmark",
    id: "b",
    categoryId: "empty",
    position: null,
  });
  expect(group(emptyGroup, "empty")).toEqual(["b"]);
  expect(() =>
    applyCommand(edited, {
      type: "move-bookmark",
      id: "a",
      categoryId: "left",
      position: { id: "x", side: "after" },
    }),
  ).toThrow(expect.objectContaining({ code: "conflict" }));
});

test.each([
  "javascript:alert(1)",
  "data:text/plain,a",
  "file:///tmp/a",
  "ftp://example.com",
  "example.com",
  "https://",
])("拒绝无效收藏网址 %s", (url) => {
  expect(() =>
    applyCommand(createDefaultState(), {
      type: "add-bookmark",
      bookmark: { id: "a", title: "名称", url, categoryId: null },
    }),
  ).toThrow(expect.objectContaining({ code: "invalid-input" }));
});

test("拒绝空标题、过长名称、重复 ID 和失效的分类引用", () => {
  const state = withCommands(
    { type: "add-category", id: "cat", name: "工作" },
    bookmark("a", "cat"),
  );
  const checks: [unknown, string][] = [
    [
      { type: "edit-bookmark", id: "a", changes: { title: "  " } },
      "invalid-input",
    ],
    [
      { type: "edit-bookmark", id: "a", changes: { title: "长".repeat(121) } },
      "invalid-input",
    ],
    [{ type: "rename-category", id: "cat", name: " " }, "invalid-input"],
    [
      { type: "rename-category", id: "cat", name: "长".repeat(81) },
      "invalid-input",
    ],
    [{ type: "add-category", id: "a", name: "重复 ID" }, "conflict"],
    [bookmark("cat"), "conflict"],
    [bookmark("b", "missing"), "conflict"],
    [
      { type: "set-layout", layout: { ...defaultLayout, showUrl: "yes" } },
      "invalid-input",
    ],
    [{ type: "move-bookmark", id: "a", categoryId: "cat" }, "invalid-input"],
  ];
  for (const [command, code] of checks) {
    expect(() => applyCommand(state, command)).toThrow(
      expect.objectContaining({ code }),
    );
  }
});

test("读取时拒绝损坏数据和未知版本", () => {
  const state = withCommands(
    { type: "add-category", id: "cat", name: "分类" },
    bookmark("a"),
  );
  const [category] = state.categories;
  const [item] = state.bookmarks;
  for (const invalid of [
    null,
    { ...state, schemaVersion: 0 },
    { ...state, revision: -1 },
    { ...state, revision: 1.5 },
    { ...state, categories: [category, category] },
    { ...state, bookmarks: [item, item] },
    { ...state, bookmarks: [{ ...item, id: category.id }] },
    { ...state, bookmarks: [{ ...item, title: "" }] },
    { ...state, bookmarks: [{ ...item, categoryId: "missing" }] },
    { ...state, bookmarks: [{ ...item, url: "javascript:alert(1)" }] },
    { ...state, layout: { ...state.layout, iconSize: 0 } },
  ]) {
    expect(() => migrate(invalid)).toThrow(
      expect.objectContaining({ code: "invalid-state" }),
    );
  }
  expect(() => migrate({ ...state, schemaVersion: 2 })).toThrow(
    expect.objectContaining({ code: "unsupported-version" }),
  );
});
