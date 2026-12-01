import { evaluateCommand } from "../domain/commands";
import { verifyCustomIcons } from "../domain/custom-icon";
import { isRecord, migrate, PerchError, stateFailure } from "../domain/state";
import type { PerchState, StateResult } from "../domain/state";

export interface SnapshotStorage {
  read(): Promise<unknown>;
  write(state: PerchState): Promise<void>;
}

export function createStateStore(storage: SnapshotStorage) {
  let pending = Promise.resolve();

  function enqueue(
    operation: () => Promise<Omit<Extract<StateResult, { ok: true }>, "ok">>,
  ): Promise<StateResult> {
    const result = pending.then(async (): Promise<StateResult> => {
      try {
        return { ok: true, ...(await operation()) };
      } catch (error) {
        return stateFailure(error);
      }
    });
    pending = result.then(() => undefined);
    return result;
  }

  return {
    read: () =>
      enqueue(async () => {
        const snapshot = await storage.read();
        const state = migrate(snapshot);
        if (snapshot === undefined) await storage.write(state);
        if (
          isRecord(snapshot) &&
          snapshot.schemaVersion !== state.schemaVersion
        ) {
          const upgraded = migrate({ ...state, revision: state.revision + 1 });
          await storage.write(upgraded);
          return { state: upgraded };
        }
        return { state };
      }),
    execute: (command: unknown) =>
      enqueue(async () => {
        const state = migrate(await storage.read());
        const { iconsToVerify, ...next } = evaluateCommand(state, command);
        if (iconsToVerify?.size && !(await verifyCustomIcons(iconsToVerify))) {
          throw new PerchError(
            "invalid-input",
            "无法读取自定义图标，数据未保存。",
          );
        }
        if (next.state !== state) await storage.write(next.state);
        return next;
      }),
  };
}
