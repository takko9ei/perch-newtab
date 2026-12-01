import { applyCommand } from "../domain/commands";
import { isRecord, migrate, stateFailure } from "../domain/state";
import type { PerchState, StateResult } from "../domain/state";

export interface SnapshotStorage {
  read(): Promise<unknown>;
  write(state: PerchState): Promise<void>;
}

export function createStateStore(storage: SnapshotStorage) {
  let pending = Promise.resolve();

  function enqueue(operation: () => Promise<PerchState>): Promise<StateResult> {
    const result = pending.then(async (): Promise<StateResult> => {
      try {
        return { ok: true, state: await operation() };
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
          return upgraded;
        }
        return state;
      }),
    execute: (command: unknown) =>
      enqueue(async () => {
        const state = migrate(await storage.read());
        const next = applyCommand(state, command);
        await storage.write(next);
        return next;
      }),
  };
}
