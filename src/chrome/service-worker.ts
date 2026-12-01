import { createStateStore } from "../storage/state-store";
import { listenForFaviconRequests } from "./favicon-api";
import { installQuickSave } from "./quick-save";
import { listenForStateRequests, snapshotStorage } from "./state-api";

const store = createStateStore(snapshotStorage);
listenForStateRequests(store);
listenForFaviconRequests();
installQuickSave(store.execute);
