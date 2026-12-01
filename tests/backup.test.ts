import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { parseJsonBackup, serializeBackup } from "../src/domain/backup";
import { parseBookmarksHtml } from "../src/domain/bookmarks-html";
import { evaluateCommand } from "../src/domain/commands";
import { makeCustomIcon } from "../src/domain/custom-icon";
import { defaultLayout } from "../src/domain/layout";
import { createDefaultState } from "../src/domain/state";
import type { Bookmark, PerchState } from "../src/domain/state";
import { createStateStore } from "../src/storage/state-store";

const icon = makeCustomIcon(
  readFileSync(new URL("../public/icons/icon-32.png", import.meta.url)),
)!;
const original: PerchState = {
  ...createDefaultState(),
  revision: 25,
  categories: [{ id: "reading", name: "资料" }],
  bookmarks: [
    {
      id: "book",
      title: "站点",
      url: "https://example.test/",
      categoryId: "reading",
      icon,
    },
  ],
  layout: { ...createDefaultState().layout, columns: 3, showUrl: false },
};
const netscape = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
  <DT><H3>资料</H3>
  <DL><p>
    <DT><H3>设计 &amp; 开发</H3>
    <DL><p>
      <DT><A HREF="https://nested.test/?q=one&amp;sort=2">设计 <b>&lt;指南&gt;</b> &#x1f4d6;</A>
      <DT><A HREF="javas&#x63;ript:alert(1)">脚本</A>
      <DT><A HREF="chrome://settings/">内部链接</A>
      <DT><A>没有地址</A>
      <DT><A HREF="https://blank.test/">  </A>
      <DT><A HREF="https://nested.test/?q=one&amp;sort=2">同文件重复</A>
    </DL><p>
    <DT><A HREF="HTTPS://EXAMPLE.TEST">已经收藏</A>
  </DL><p>
  <DT><H3>设计 &amp; 开发</H3></DT>
  <DL><p><DT><A HREF="http://second.test">同名目录</A></DL><p>
  <DT><A HREF="https://root.test">根目录 &quot;书签&quot;</A>
  <IMG SRC="https://ignored.test/track.png">
  <SCRIPT>throw new Error('ignored');</SCRIPT>
</DL><p>`;

afterEach(() => vi.unstubAllGlobals());

function command(format: "json" | "html", text: string) {
  return { type: "import-backup", format, text };
}

test("导出和读回完整 v1 快照，包含布局和自定义图标", async () => {
  const close = vi.fn();
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ close }));
  const text = await serializeBackup(original);
  expect(close).toHaveBeenCalledOnce();
  expect(parseJsonBackup(`\uFEFF${text}`)).toEqual(original);

  const result = evaluateCommand(createDefaultState(), command("json", text));
  expect(result.state).toEqual({ ...original, revision: 1 });
  expect(result.importReport).toEqual({
    imported: 1,
    skipped: 0,
    failed: 0,
    categoriesAdded: 1,
  });
  expect([...result.iconsToVerify!]).toEqual([icon]);
});

test("兼容没有图标的 P2 快照，并丢弃未知字段、规范化导入值", () => {
  const incoming = JSON.stringify({
    ...original,
    ignored: { should: "discard" },
    categories: [
      { ...original.categories[0], name: " 资料 ", markup: "<img>" },
    ],
    bookmarks: [
      {
        id: "book",
        title: " 站点 ",
        url: "HTTPS://EXAMPLE.TEST",
        categoryId: "reading",
        other: true,
      },
    ],
    layout: { ...original.layout, ignored: "value" },
  });
  const expected = {
    ...original,
    bookmarks: [{ ...original.bookmarks[0], icon: undefined }],
  };
  expect(parseJsonBackup(incoming)).toEqual(expected);
});

test("导入和导出拒绝不完整或不安全的 JSON 快照", async () => {
  const [bookmark] = original.bookmarks;
  for (const bad of [
    null,
    {},
    { ...original, revision: -1 },
    { ...original, schemaVersion: "1" },
    {
      ...original,
      categories: [original.categories[0], original.categories[0]],
    },
    { ...original, bookmarks: [bookmark, bookmark] },
    { ...original, bookmarks: [{ ...bookmark, id: "reading" }] },
    { ...original, bookmarks: [{ ...bookmark, title: 1 }] },
    { ...original, bookmarks: [{ ...bookmark, categoryId: "missing" }] },
    { ...original, bookmarks: [{ ...bookmark, url: "javascript:alert(1)" }] },
    { ...original, bookmarks: [{ ...bookmark, url: "data:text/html,hi" }] },
    {
      ...original,
      bookmarks: [
        {
          ...bookmark,
          icon: { ...icon, dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" },
        },
      ],
    },
  ]) {
    expect(() => parseJsonBackup(JSON.stringify(bad))).toThrow(
      expect.objectContaining({ code: "invalid-input" }),
    );
  }
  expect(() => parseJsonBackup("{")).toThrow(
    expect.objectContaining({ code: "invalid-input" }),
  );
  expect(() =>
    parseJsonBackup(JSON.stringify({ ...original, schemaVersion: 2 })),
  ).toThrow(expect.objectContaining({ code: "unsupported-version" }));
  await expect(
    serializeBackup({
      ...original,
      bookmarks: [{ ...bookmark, categoryId: "missing" }],
    }),
  ).rejects.toMatchObject({ code: "invalid-state" });
});

test("导入使用默认值修复无效布局字段，并保留有效偏好和收藏", () => {
  const text = JSON.stringify({
    ...original,
    layout: { ...original.layout, showUrl: "no", iconSize: 0 },
  });
  expect(parseJsonBackup(text)).toEqual({
    ...original,
    layout: { ...original.layout, showUrl: defaultLayout.showUrl },
  });
});

test("保存所有布局设置后导出，再导入可还原布局", async () => {
  let snapshot = createDefaultState();
  const store = createStateStore({
    read: async () => snapshot,
    write: async (state) => {
      snapshot = state;
    },
  });
  const results = await Promise.all([
    store.execute({
      type: "update-layout",
      changes: { displayMode: "top-icon", iconSize: 40, titleSize: 17 },
    }),
    store.execute({
      type: "update-layout",
      changes: { showUrl: false, columns: 6, density: "loose" },
    }),
    store.execute({
      type: "update-layout",
      changes: { maxWidth: 1440, groupLayout: "columns" },
    }),
    store.read(),
  ]);
  expect(results.every(({ ok }) => ok)).toBe(true);
  const layout = {
    displayMode: "top-icon",
    iconSize: 40,
    titleSize: 17,
    showUrl: false,
    columns: 6,
    density: "loose",
    maxWidth: 1440,
    groupLayout: "columns",
  };
  const saved = results[3];
  if (!saved.ok) throw new Error(saved.message);
  const json = await serializeBackup(saved.state);
  expect(parseJsonBackup(json).layout).toEqual(layout);
  await store.execute({ type: "update-layout", changes: defaultLayout });
  expect(snapshot.layout).toEqual(defaultLayout);
  await expect(store.execute(command("json", json))).resolves.toMatchObject({
    ok: true,
    state: { layout },
  });
});

test("JSON 合并跳过规范化后的重复网址，并处理跨快照的 ID 冲突", () => {
  const incoming: PerchState = {
    ...original,
    categories: [
      { id: "reading", name: "新分类" },
      { id: "second", name: "资料" },
    ],
    bookmarks: [
      {
        id: "row1",
        title: "重复",
        url: "https://EXAMPLE.test",
        categoryId: "reading",
      },
      {
        id: "book",
        title: "新网址",
        url: "https://new.test",
        categoryId: "reading",
        icon,
      },
      {
        id: "row2",
        title: "本批重复",
        url: "https://NEW.test/",
        categoryId: "second",
      },
    ],
    layout: { ...original.layout, columns: 2 },
  };
  const request = command("json", JSON.stringify(incoming));
  const first = evaluateCommand(original, request);
  const moved = first.state.categories.find(({ name }) => name === "新分类")!;
  expect(moved.id).not.toBe("reading");
  expect(first.state.bookmarks).toEqual([
    original.bookmarks[0],
    {
      ...incoming.bookmarks[1],
      id: expect.any(String),
      categoryId: moved.id,
      url: "https://new.test/",
    },
  ]);
  expect(first.state.bookmarks[1].id).not.toBe("book");
  expect(first.state.layout).toEqual(incoming.layout);
  expect(first.importReport).toEqual({
    imported: 1,
    skipped: 2,
    failed: 0,
    categoriesAdded: 2,
  });

  const again = evaluateCommand(first.state, request);
  expect(again.state).toBe(first.state);
  expect(again.importReport).toEqual({
    imported: 0,
    skipped: 3,
    failed: 0,
    categoriesAdded: 0,
  });
});

test("解析 Chrome 导出格式的多级目录、转义字符与无效记录", () => {
  const result = parseBookmarksHtml(netscape);
  expect(result.folders).toEqual(["资料", "设计 & 开发"]);
  expect(result.failed).toBe(4);
  expect(
    result.bookmarks.map(({ title, url, categoryId }) => [
      title,
      url,
      categoryId,
    ]),
  ).toEqual([
    ["设计 <指南> 📖", "https://nested.test/?q=one&sort=2", "设计 & 开发"],
    ["同文件重复", "https://nested.test/?q=one&sort=2", "设计 & 开发"],
    ["已经收藏", "https://example.test/", "资料"],
    ["同名目录", "http://second.test/", "设计 & 开发"],
    ['根目录 "书签"', "https://root.test/", null],
  ]);
  expect(() =>
    parseBookmarksHtml("<DL><DT><A HREF='https://example.test'>html</A></DL>"),
  ).toThrow(expect.objectContaining({ code: "invalid-input" }));
});

test("HTML 合并只新增有效且不重复的条目，同名文件夹共用分类", () => {
  const result = evaluateCommand(original, command("html", netscape));
  expect(result.importReport).toEqual({
    imported: 3,
    skipped: 2,
    failed: 4,
    categoriesAdded: 1,
  });
  expect(result.state.categories.map(({ name }) => name)).toEqual([
    "资料",
    "设计 & 开发",
  ]);
  expect(result.state.bookmarks.map(({ categoryId }) => categoryId)).toEqual([
    "reading",
    result.state.categories[1].id,
    result.state.categories[1].id,
    null,
  ]);
  expect(result.state.layout).toEqual(original.layout);
});

test("数据存储在整份备份及图标通过校验后才提交，并在写入失败后保留快照", async () => {
  let snapshot = original;
  const write = vi.fn(async (value: PerchState) => {
    snapshot = value;
  });
  const store = createStateStore({ read: async () => snapshot, write });
  const fresh: Bookmark = {
    id: "good",
    title: "有效",
    url: "https://good.test/",
    categoryId: null,
  };
  const invalid = { ...fresh, id: "bad", url: "javascript:alert(1)" };
  const invalidBackup = { ...original, bookmarks: [fresh, invalid] };
  await expect(
    store.execute(command("json", JSON.stringify(invalidBackup))),
  ).resolves.toMatchObject({ ok: false, code: "invalid-input" });
  expect(write).not.toHaveBeenCalled();

  const unreadable = { ...icon, dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
  const iconBackup = {
    ...original,
    bookmarks: [fresh, { ...original.bookmarks[0], icon: unreadable }],
  };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockRejectedValue(new Error("Invalid image")),
  );
  await expect(
    store.execute(command("json", JSON.stringify(iconBackup))),
  ).resolves.toMatchObject({ ok: false, code: "invalid-input" });
  expect(write).not.toHaveBeenCalled();

  const valid = command(
    "json",
    JSON.stringify({ ...original, bookmarks: [fresh] }),
  );
  write.mockRejectedValueOnce(new Error("quota"));
  await expect(store.execute(valid)).resolves.toMatchObject({
    ok: false,
    code: "storage-error",
  });
  expect(snapshot).toBe(original);
  await expect(store.execute(valid)).resolves.toMatchObject({
    ok: true,
    importReport: { imported: 1 },
  });
  expect(snapshot.bookmarks).toEqual([...original.bookmarks, fresh]);
});
