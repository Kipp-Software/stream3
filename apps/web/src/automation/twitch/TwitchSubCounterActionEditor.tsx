import {
  resolveTwitchSubCounterCount,
  twitchSubCounterSetError,
  type TwitchSubCounterGetOperation,
  type TwitchSubCounterSetOperation,
} from "@stream3/contracts";
import { TemplateInput } from "../editor/TemplateInput";
import { Text } from "../../ui/Text";
export function TwitchSubCounterActionEditor({
  operation: op,
  change,
}: {
  operation: TwitchSubCounterGetOperation | TwitchSubCounterSetOperation;
  change: (
    operation: TwitchSubCounterGetOperation | TwitchSubCounterSetOperation,
  ) => void;
}) {
  const issue =
    op.type === "sub-counter-set" ? twitchSubCounterSetError(op) : undefined;
  return (
    <>
      {op.type === "sub-counter-set" && (
        <>
          <TemplateInput
            label="Count"
            value={String(op.count)}
            onChange={(text) => {
              let count: number | string = text;
              try {
                count = resolveTwitchSubCounterCount(text) ?? text;
              } catch {}
              change({ ...op, count });
            }}
          />

          {issue && (
            <Text size="small" tone="warning">
              {issue}
            </Text>
          )}
        </>
      )}
    </>
  );
}
