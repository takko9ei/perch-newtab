import { expect, test, vi } from "vitest";
import { applyCommand, evaluateCommand } from "../src/domain/commands";
import type { Command } from "../src/domain/commands";
import { createDefaultState } from "../src/domain/state";
import { createStateStore } from "../src/storage/state-store";

function exampleState() {
  return {
    ...createDefaultState(),
    categories: [
      { id: "work", name: "工作" },
      { id: "reading", name: "阅读" },
    ],
    bookmarks: [
      {
        id: "a",
        title: "站点甲",
        url: "https://a.example",
        categoryId: "work",
      },
      {
        id: "b",
        title: "站点乙",
        url: "https://b.example/",
        categoryId: "reading",
      },
      { id: "c", title: "站点丙", url: "https://c.example/", categoryId: null },
      {
        id: "d",
        title: "站点丁",
        url: "https://d.example/",
        categoryId: "work",
      },
    ],
  };
}

function batch(
  mode: "review" | "add" | "skip-duplicates",
  ...lines: string[]
): Command {
  return {
    type: "add-bookmarks",
    mode,
    rows: lines.map((text, index) => ({ id: `row-${index}`, text })),
  };
}

test("批量删除只移除所选 ID，并一次提交", () => {
  const state = exampleState();
  const result = applyCommand(state, {
    type: "delete-bookmarks",
    ids: ["d", "a", "a"],
  });
  expect(result.bookmarks.map(({ id }) => id)).toEqual(["b", "c"]);
  expect(result.categories).toEqual(state.categories);
  expect(result.revision).toBe(state.revision + 1);
});

test("批量移动保留目标组和被移动收藏的相对顺序，也支持移到未分类", () => {
  const state = exampleState();
  const moved = applyCommand(state, {
    type: "move-bookmarks",
    ids: ["c", "a", "b"],
    categoryId: "reading",
  });
  expect(moved.bookmarks.map(({ id, categoryId }) => [id, categoryId])).toEqual(
    [
      ["b", "reading"],
      ["a", "reading"],
      ["c", "reading"],
      ["d", "work"],
    ],
  );
  expect(moved.revision).toBe(state.revision + 1);
  const uncategorized = applyCommand(moved, {
    type: "move-bookmarks",
    ids: ["d", "b"],
    categoryId: null,
  });
  expect(
    uncategorized.bookmarks
      .filter(({ categoryId }) => categoryId === null)
      .map(({ id }) => id),
  ).toEqual(["b", "d"]);
});

test.each([
  [{ type: "delete-bookmarks", ids: [] }, "invalid-input"],
  [{ type: "delete-bookmarks", ids: ["a", "missing"] }, "conflict"],
  [
    { type: "move-bookmarks", ids: ["a", 123], categoryId: null },
    "invalid-input",
  ],
  [
    { type: "move-bookmarks", ids: ["a", "missing"], categoryId: null },
    "conflict",
  ],
  [{ type: "move-bookmarks", ids: ["a"], categoryId: "missing" }, "conflict"],
])("批量操作遇到无效选择或失效目标时原子失败", async (command, code) => {
  const write = vi.fn();
  const store = createStateStore({ read: async () => exampleState(), write });
  await expect(store.execute(command)).resolves.toMatchObject({
    ok: false,
    code,
  });
  expect(write).not.toHaveBeenCalled();
});

test("批量添加逐行校验，报告现有和批内重复，并可跳过重复", () => {
  const state = exampleState();
  const lines = [
    "  备选标题\thttps://A.example:443/  ",
    "新站点 文档 https://new.example/docs",
    "危险链接 javascript:alert(1)",
    "",
    "https://host.example",
    "重复标题 https://HOST.example:443/",
    `${"字".repeat(121)} https://long.example`,
  ];
  const preview = evaluateCommand(state, batch("review", ...lines));
  expect(preview.state).toBe(state);
  expect(preview.batch).toEqual({
    validCount: 2,
    addedCount: 0,
    issues: [
      {
        line: 1,
        kind: "duplicate",
        message: "已收藏「站点甲」（分类：工作）。",
      },
      {
        line: 3,
        kind: "invalid",
        message: "请输入有效的 HTTP 或 HTTPS 链接。",
      },
      {
        line: 6,
        kind: "duplicate",
        message: "本批已有相同链接「host.example」（分类：未分类）。",
      },
      { line: 7, kind: "invalid", message: "标题须包含 1 至 120 个字符。" },
    ],
  });
  expect(evaluateCommand(state, batch("add", ...lines))).toEqual(preview);
  const added = evaluateCommand(state, batch("skip-duplicates", ...lines));
  expect(added.batch).toEqual({ ...preview.batch, addedCount: 2 });
  expect(added.state.revision).toBe(state.revision + 1);
  expect(added.state.bookmarks.slice(-2)).toEqual([
    {
      id: "row-1",
      title: "新站点 文档",
      url: "https://new.example/docs",
      categoryId: null,
    },
    {
      id: "row-4",
      title: "host.example",
      url: "https://host.example/",
      categoryId: null,
    },
  ]);
});

test("没有重复时保存有效行；整批无效时不写入", () => {
  const state = exampleState();
  const invalid = evaluateCommand(
    state,
    batch("add", "file:///tmp/demo", "无效网址"),
  );
  expect(invalid.state).toBe(state);
  expect(invalid.batch).toMatchObject({ validCount: 0, addedCount: 0 });
  const mixed = evaluateCommand(
    state,
    batch("add", "无效网址", "资料\thttps://docs.example"),
  );
  expect(mixed.batch).toMatchObject({
    validCount: 1,
    addedCount: 1,
    issues: [{ line: 1, kind: "invalid" }],
  });
  expect(mixed.state.bookmarks.at(-1)?.title).toBe("资料");
});

test("快速收藏和批量提交在写入队列中以最新快照检测重复", async () => {
  let state = exampleState();
  const write = vi.fn(async (next: typeof state) => {
    state = next;
  });
  const store = createStateStore({ read: async () => state, write });
  const lines = ["https://new.example", "https://other.example"];
  await expect(store.execute(batch("review", ...lines))).resolves.toMatchObject(
    { ok: true, batch: { validCount: 2, issues: [] } },
  );
  const first = {
    type: "save-page",
    bookmark: {
      id: "page",
      title: "网页",
      url: lines[0],
      categoryId: "reading",
    },
  };
  const [saved, duplicate, blocked] = await Promise.all([
    store.execute(first),
    store.execute({
      ...first,
      bookmark: {
        ...first.bookmark,
        id: "another",
        url: "https://NEW.example/",
      },
    }),
    store.execute(batch("add", ...lines)),
  ]);
  expect(saved).toMatchObject({ ok: true });
  expect(duplicate).toEqual({
    ok: false,
    code: "duplicate",
    message: "已收藏「网页」（分类：阅读）。",
  });
  expect(blocked).toMatchObject({
    ok: true,
    batch: {
      validCount: 1,
      addedCount: 0,
      issues: [{ line: 1, kind: "duplicate" }],
    },
  });
  expect(write).toHaveBeenCalledTimes(1);
  await expect(
    store.execute(batch("skip-duplicates", ...lines)),
  ).resolves.toMatchObject({ ok: true, batch: { addedCount: 1 } });
  expect(write).toHaveBeenCalledTimes(2);
});
