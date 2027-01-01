import { createEngineHost } from "@stream3/live/engine/host";
import { runLiveOwner } from "./owner.ts";

const directory = process.argv[2]!;
await runLiveOwner(directory, process.argv[3]!, createEngineHost(directory));
