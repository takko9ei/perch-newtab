import { expect, test, vi } from "vitest";
import { createDefaultState } from "../src/domain/state";
import type { PerchState } from "../src/domain/state";
import { createStateStore } from "../src/storage/state-store";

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
