import { isRecord, migrate, stateFailure } from "../domain/state";
import type { Command } from "../domain/commands";
import type { PerchState, StateResult } from "../domain/state";
import type { SnapshotStorage } from "../storage/state-store";

const storageKey = "perchState";

type Request =
  { type: "perch:read" } | { type: "perch:execute"; command: Command };

type StorageListener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string,
) => void;

declare const chrome: {
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
    onChanged: {
      addListener(listener: StorageListener): void;
      removeListener(listener: StorageListener): void;
    };
  };
  runtime: {
    sendMessage(request: Request): Promise<StateResult | undefined>;
    onMessage: {
      addListener(
        listener: (
          request: unknown,
          sender: unknown,
          sendResponse: (result: StateResult) => void,
        ) => true | undefined,
      ): void;
    };
  };
};

export const snapshotStorage: SnapshotStorage = {
  async read() {
    const snapshot = await chrome.storage.local.get(storageKey);
    return snapshot[storageKey];
  },
  write(state: PerchState) {
    return chrome.storage.local.set({ [storageKey]: state });
  },
};

export function listenForStateRequests(store: {
  read(): Promise<StateResult>;
  execute(command: unknown): Promise<StateResult>;
}): void {
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (!isRecord(request)) return;
    if (request.type === "perch:read") {
      void store.read().then(sendResponse);
      return true;
    }
    if (request.type === "perch:execute") {
      void store.execute(request.command).then(sendResponse);
      return true;
    }
  });
}

async function requestState(request: Request): Promise<StateResult> {
  try {
    const reply = await chrome.runtime.sendMessage(request);
    return reply ?? stateFailure(undefined);
  } catch (error) {
    return stateFailure(error);
  }
}

export const stateClient = {
  read: () => requestState({ type: "perch:read" }),
  execute: (command: Command) =>
    requestState({ type: "perch:execute", command }),
  subscribe(listener: (result: StateResult) => void): () => void {
    const changed: StorageListener = (changes, area) => {
      if (area !== "local" || !Object.hasOwn(changes, storageKey)) return;
      let result: StateResult;
      try {
        result = { ok: true, state: migrate(changes[storageKey].newValue) };
      } catch (error) {
        result = stateFailure(error);
      }
      listener(result);
    };

    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  },
};
