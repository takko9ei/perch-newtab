import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { makeCustomIcon } from "../src/domain/custom-icon";
import { createDefaultState } from "../src/domain/state";
import type { PerchState } from "../src/domain/state";
import { createStateStore } from "../src/storage/state-store";

afterEach(() => vi.unstubAllGlobals());

function add(id: string) {
  return {
    type: "add-bookmark",
    bookmark: { id, title: id, url: `https://${id}.example`, categoryId: null },
  };
}

function memoryStorage(initial?: unknown) {
  let snapshot = initial;
  const read = vi.fn(async () => structuredClone(snapshot));
  const write = vi.fn(async (state: PerchState) => {
    snapshot = structuredClone(state);
  });
  return { read, write, current: () => snapshot };
}

test("只在缺少键时创建默认快照", async () => {
  const storage = memoryStorage();
  const store = createStateStore(storage);
  await expect(store.read()).resolves.toEqual({
    ok: true,
    state: createDefaultState(),
  });
  await store.read();
  expect(storage.write).toHaveBeenCalledTimes(1);
  expect(storage.current()).toEqual(createDefaultState());
});

test("并发写入串行合并，读请求能看到已提交的结果", async () => {
  const storage = memoryStorage();
  const store = createStateStore(storage);
  const [a, b, title, url, read] = await Promise.all([
    store.execute(add("a")),
    store.execute(add("b")),
    store.execute({
      type: "edit-bookmark",
      id: "a",
      changes: { title: "更新" },
    }),
    store.execute({
      type: "edit-bookmark",
      id: "a",
      changes: { url: "http://new.example" },
    }),
    store.read(),
  ]);
  expect(
    [a, b, title, url, read].map((reply) => reply.ok && reply.state.revision),
  ).toEqual([1, 2, 3, 4, 4]);
  expect(read).toEqual({
    ok: true,
    state: {
      ...createDefaultState(),
      revision: 4,
      bookmarks: [
        {
          id: "a",
          title: "更新",
          url: "http://new.example/",
          categoryId: null,
        },
        { id: "b", title: "b", url: "https://b.example/", categoryId: null },
      ],
    },
  });
  expect(storage.write).toHaveBeenCalledTimes(4);
});

test("提交成功才应答，后续命令等待在途提交", async () => {
  const storage = memoryStorage(createDefaultState());
  const store = createStateStore(storage);
  let signalStarted!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    signalStarted = resolve;
  });
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  storage.write.mockImplementationOnce(async (state) => {
    signalStarted();
    await barrier;
    await storage.write(state);
  });
  const first = store.execute(add("a"));
  const second = store.execute(add("b"));
  const completed = vi.fn();
  void first.then(completed);
  await started;
  expect(completed).not.toHaveBeenCalled();
  expect(storage.read).toHaveBeenCalledTimes(1);
  release();
  await expect(first).resolves.toMatchObject({
    ok: true,
    state: { revision: 1 },
  });
  await expect(second).resolves.toMatchObject({
    ok: true,
    state: { revision: 2 },
  });
});

test("写入失败和并发删除冲突均不阻塞后续命令", async () => {
  const storage = memoryStorage();
  storage.write.mockRejectedValueOnce(new Error("quota"));
  const store = createStateStore(storage);
  const results = await Promise.all([
    store.execute(add("failed")),
    store.execute(add("saved")),
    store.execute({ type: "delete-bookmark", id: "saved" }),
    store.execute({
      type: "edit-bookmark",
      id: "saved",
      changes: { title: "旧修改" },
    }),
    store.execute(add("fresh")),
  ]);
  expect(results).toMatchObject([
    { ok: false, code: "storage-error" },
    { ok: true, state: { revision: 1 } },
    { ok: true, state: { revision: 2 } },
    { ok: false, code: "conflict" },
    { ok: true, state: { revision: 3, bookmarks: [{ id: "fresh" }] } },
  ]);
  expect(storage.current()).toEqual(results[4].ok && results[4].state);
});

test("自定义图标通过解码后才替换，普通编辑保留图标并可恢复默认", async () => {
  const png = readFileSync(
    new URL("../public/icons/icon-32.png", import.meta.url),
  );
  const icon = makeCustomIcon(png)!;
  const corruptIcon = makeCustomIcon(png.subarray(0, 8))!;
  const close = vi.fn();
  const decode = vi
    .fn()
    .mockResolvedValueOnce({ close })
    .mockRejectedValueOnce(new Error("Invalid image"));
  vi.stubGlobal("createImageBitmap", decode);
  const storage = memoryStorage(createDefaultState());
  const store = createStateStore(storage);
  const added = await store.execute({
    ...add("a"),
    bookmark: { ...add("a").bookmark, icon },
  });
  expect(added).toMatchObject({ ok: true, state: { bookmarks: [{ icon }] } });
  expect(close).toHaveBeenCalledOnce();

  const edit = { type: "edit-bookmark", id: "a" };
  const renamed = await store.execute({
    ...edit,
    changes: { title: "新名称" },
  });
  expect(renamed).toMatchObject({
    ok: true,
    state: { revision: 2, bookmarks: [{ title: "新名称", icon }] },
  });
  await expect(
    store.execute({ ...edit, changes: { icon: corruptIcon } }),
  ).resolves.toMatchObject({ ok: false, code: "invalid-input" });
  expect(storage.current()).toEqual(renamed.ok && renamed.state);
  expect(storage.write).toHaveBeenCalledTimes(2);

  const reset = await store.execute({ ...edit, changes: { icon: null } });
  expect(reset).toMatchObject({
    ok: true,
    state: { revision: 3, bookmarks: [{ title: "新名称" }] },
  });
  expect(reset.ok && reset.state.bookmarks[0]).not.toHaveProperty("icon");
  expect(decode).toHaveBeenCalledTimes(2);
});

test.each([
  [null, "invalid-state"],
  [{ ...createDefaultState(), bookmarks: "损坏" }, "invalid-state"],
  [{ ...createDefaultState(), schemaVersion: 5 }, "unsupported-version"],
])("损坏或过新的快照不会被覆盖", async (snapshot, code) => {
  const storage = memoryStorage(snapshot);
  const store = createStateStore(storage);
  await expect(store.read()).resolves.toMatchObject({ ok: false, code });
  await expect(store.execute(add("a"))).resolves.toMatchObject({
    ok: false,
    code,
  });
  expect(storage.write).not.toHaveBeenCalled();
  expect(storage.current()).toEqual(snapshot);
});
