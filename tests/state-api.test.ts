import { afterEach, expect, test, vi } from "vitest";
import { stateClient } from "../src/chrome/state-api";
import { createDefaultState } from "../src/domain/state";

afterEach(() => vi.unstubAllGlobals());

test("订阅仅接收本地收藏快照，校验变更数据并支持取消订阅", () => {
  const addListener = vi.fn();
  const removeListener = vi.fn();
  vi.stubGlobal("chrome", {
    storage: { onChanged: { addListener, removeListener } },
  });
  const receive = vi.fn();
  const unsubscribe = stateClient.subscribe(receive);
  expect(addListener).toHaveBeenCalledOnce();
  const [notify] = addListener.mock.calls[0];
  const state = { ...createDefaultState(), revision: 7 };
  const change = { perchState: { newValue: state } };

  notify(change, "sync");
  notify({ perchFavicons: { newValue: [] } }, "local");
  expect(receive).not.toHaveBeenCalled();

  notify(change, "local");
  notify({ perchState: { newValue: { ...state, bookmarks: null } } }, "local");
  expect(receive).toHaveBeenNthCalledWith(1, { ok: true, state });
  expect(receive).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ ok: false, code: "invalid-state" }),
  );

  unsubscribe();
  expect(removeListener).toHaveBeenCalledWith(notify);
});

test("运行时消息读取失败后仍可执行命令，未收到响应时返回存储错误", async () => {
  const result = { ok: true, state: createDefaultState() };
  const sendMessage = vi
    .fn()
    .mockRejectedValueOnce(new Error("Extension context invalidated"))
    .mockResolvedValueOnce(result)
    .mockResolvedValueOnce(undefined);
  vi.stubGlobal("chrome", { runtime: { sendMessage } });
  const command = { type: "delete-bookmark", id: "a" } as const;

  await expect(stateClient.read()).resolves.toMatchObject({
    ok: false,
    code: "storage-error",
  });
  await expect(stateClient.execute(command)).resolves.toEqual(result);
  await expect(stateClient.read()).resolves.toMatchObject({
    ok: false,
    code: "storage-error",
  });
  expect(sendMessage).toHaveBeenNthCalledWith(1, { type: "perch:read" });
  expect(sendMessage).toHaveBeenNthCalledWith(2, {
    type: "perch:execute",
    command,
  });
});
