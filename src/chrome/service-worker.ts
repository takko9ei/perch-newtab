import { createStateStore } from "../storage/state-store";
import { listenForStateRequests, snapshotStorage } from "./state-api";

listenForStateRequests(createStateStore(snapshotStorage));
