import { createHash } from "node:crypto";
import { pluginFrameContent } from "@stream3/contracts";
export const pluginFrameIdentity = (
  component: Parameters<typeof pluginFrameContent>[0],
) => createHash("sha256").update(pluginFrameContent(component)).digest("hex");
