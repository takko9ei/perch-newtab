import { createStateStore } from "../storage/state-store";
import { installQuickSave } from "./quick-save";
import { listenForStateRequests, snapshotStorage } from "./state-api";

const store = createStateStore(snapshotStorage);
listenForStateRequests(store);
installQuickSave(store.execute);
