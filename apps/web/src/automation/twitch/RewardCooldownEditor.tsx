import { useLayoutEffect, useRef, useState } from "react";
import {
  parseWholeDecimal,
  twitchRewardCooldownError,
  type AccountConnection,
  type TwitchRewardCooldownOperation,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { AudienceResourceField } from "../resources/AudienceResourceField";
import type { AudienceResourceState } from "../resources/useAudienceResource";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function RewardCooldownEditor({
  client,
  active,
  accounts,
  resource,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  resource: AudienceResourceState;
  operation: TwitchRewardCooldownOperation;
  change: (operation: TwitchRewardCooldownOperation) => void;
}) {
  const latestChange = useRef(change);
  useLayoutEffect(() => {
    latestChange.current = change;
  });
  const account = accounts.find((value) => value.provider === "twitch");
  const accountKey = JSON.stringify([
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const pending = useRef<{
    revision: number;
    controller: AbortController;
  } | null>(null);
  const revision = useRef(0);
  const [state, setState] = useState<
    { status: "idle" | "pending" } | { status: "failed"; message: string }
  >({ status: "idle" });
  const invalidate = () => {
    revision.current = revision.current + 1;
    pending.current?.controller.abort();
    pending.current = null;
  };
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], accountKey) ||
    !Object.is(previousInputs[3], op)
  ) {
    setPreviousInputs([client, active, accountKey, op]);
    setState({ status: "idle" });
  }
  useLayoutEffect(() => {
    return () => {
      revision.current = revision.current + 1;
      pending.current?.controller.abort();
      pending.current = null;
    };
  }, [client, active, accountKey, op]);
  const edit = (operation: TwitchRewardCooldownOperation) => {
    invalidate();
    setState({ status: "idle" });
    change(operation);
  };
  const canRead =
    active &&
    account?.status === "connected" &&
    account.scopes.some(
      (scope) =>
        scope === "channel:read:redemptions" ||
        scope === "channel:manage:redemptions",
    );
  const literal = op.rewardId.length > 0 && !op.rewardId.includes("{{");
  const fill = async () => {
    if (!canRead || !literal || !account?.accountId) return;
    invalidate();
    const current = revision.current;
    const controller = new AbortController();
    pending.current = { revision: current, controller };
    setState({ status: "pending" });
    const accountId = account.accountId;
    const rewardId = op.rewardId;
    try {
      const result = await client.request(
        "/api/accounts/twitch/reward-cooldown",
        { rewardId },
        { signal: controller.signal },
      );
      if (controller.signal.aborted || revision.current !== current) return;
      if (result.accountId !== accountId || result.rewardId !== rewardId)
        throw new Error(
          "The reward or account changed. Read the cooldown again.",
        );
      pending.current = null;
      setState({ status: "idle" });
      latestChange.current({ ...op, seconds: result.effectiveSeconds });
    } catch (error) {
      if (controller.signal.aborted || revision.current !== current) return;
      pending.current = null;
      setState({
        status: "failed",
        message:
          error instanceof Error ? error.message : "Cooldown unavailable.",
      });
    }
  };
  // An aborted scope must not leave a stale pending state disabling a fresh read.
  const busy = state.status === "pending";
  return (
    <>
      <AudienceResourceField
        resource={resource}
        label="Reward"
        value={op.rewardId}
        onChange={(rewardId) => edit({ ...op, rewardId })}
      />
      <Field label="Mode" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.mode}
          options={[
            { value: "set", label: "Set" },
            { value: "add", label: "Add" },
          ]}
          onValueChange={(mode) => edit({ ...op, mode: mode as "set" | "add" })}
        />
      </Field>
      <Field label="Seconds" layout="row" xstyle={automationForm.field}>
        <TemplateInput
          label="Seconds"
          value={String(op.seconds)}
          onChange={(value) => {
            let seconds: number | string = value;
            try {
              seconds = parseWholeDecimal(value, "Seconds");
            } catch {
              /* Keep unfinished text. */
            }
            edit({ ...op, seconds });
          }}
        />
      </Field>
      <Field
        label="Current cooldown"
        layout="row"
        xstyle={automationForm.field}
      >
        <Button
          disabled={!canRead || !literal || busy}
          onClick={() => void fill()}
        >
          {busy ? "Reading…" : "Set from reward"}
        </Button>
      </Field>
      {twitchRewardCooldownError(op.seconds, op.mode) && (
        <Text tone="warning" size="small">
          {twitchRewardCooldownError(op.seconds, op.mode)}
        </Text>
      )}
      {state.status === "failed" && (
        <Text tone="warning" size="small">
          {state.message}
        </Text>
      )}

      {account?.status === "connected" &&
        !account.scopes.includes("channel:manage:redemptions") && (
          <Text tone="warning" size="small">
            Reconnect Twitch in Connections to grant reward management access.
          </Text>
        )}
    </>
  );
}
