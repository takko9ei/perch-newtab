export const faviconCacheKey = "perchFavicons";

declare const chrome: {
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(key: string): Promise<void>;
    };
  };
};

let pendingWrite = Promise.resolve();

export async function readLocal(key: string): Promise<unknown> {
  return (await chrome.storage.local.get(key))[key];
}

export function writeLocal(key: string, value: unknown): Promise<void> {
  const write = pendingWrite.then(async () => {
    try {
      await chrome.storage.local.set({ [key]: value });
    } catch (error) {
      // Free optional cache space before failing a business snapshot write.
      if (
        key === faviconCacheKey ||
        !(error instanceof Error) ||
        !/(?:QUOTA_BYTES|kQuotaBytes)/u.test(error.message) ||
        !(await readLocal(faviconCacheKey))
      ) {
        throw error;
      }
      await chrome.storage.local.remove(faviconCacheKey);
      await chrome.storage.local.set({ [key]: value });
    }
  });
  pendingWrite = write.catch(() => undefined);
  return write;
}
