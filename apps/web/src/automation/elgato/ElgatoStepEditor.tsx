import { ElgatoStudioEditor } from "./ElgatoStudioEditor";
import { ElgatoCameraHubEditor } from "./ElgatoCameraHubEditor";
import type { Stream3Client } from "@stream3/client";
import {
  isElgatoStudioOperation,
  isCameraHubOperation,
  isWaveLinkOperation,
  isElgatoMcpOperation,
  isControlCenterOperation,
  isWaveLink3Operation,
  isStreamDeckOperation,
  type ElgatoOperation,
} from "@stream3/contracts";
import { ElgatoWaveLinkEditor } from "./ElgatoWaveLinkEditor";
import { ElgatoMcpEditor } from "./ElgatoMcpEditor";
import { ElgatoControlCenterEditor } from "./ElgatoControlCenterEditor";
import { ElgatoWaveLink3Editor } from "./ElgatoWaveLink3Editor";
import { ElgatoStreamDeckEditor } from "./ElgatoStreamDeckEditor";
export function ElgatoStepEditor({
  operation,
  change,
  client,
}: {
  client: Stream3Client;
  operation: ElgatoOperation;
  change: (operation: ElgatoOperation) => void;
}) {
  const editor = (() => {
    if (isElgatoStudioOperation(operation))
      return <ElgatoStudioEditor operation={operation} change={change} />;
    if (isCameraHubOperation(operation))
      return <ElgatoCameraHubEditor operation={operation} change={change} />;
    if (isWaveLinkOperation(operation))
      return <ElgatoWaveLinkEditor operation={operation} change={change} />;
    if (isElgatoMcpOperation(operation))
      return <ElgatoMcpEditor operation={operation} change={change} />;
    if (isControlCenterOperation(operation))
      return (
        <ElgatoControlCenterEditor operation={operation} change={change} />
      );
    if (isWaveLink3Operation(operation))
      return <ElgatoWaveLink3Editor operation={operation} change={change} />;
    if (isStreamDeckOperation(operation))
      return (
        <ElgatoStreamDeckEditor
          client={client}
          operation={operation}
          change={change}
        />
      );
    return null;
  })();
  return <>{editor}</>;
}
