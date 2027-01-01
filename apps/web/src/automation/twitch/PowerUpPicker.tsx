import {
  twitchCustomPowerUpReadScopes,
  type AccountConnection,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { useEffect, useState } from "react";
import { SearchPicker } from "../../ui/SearchPicker";
import { Text } from "../../ui/Text";
import { Button } from "../../ui/Button";

type Props = {
  client: Stream3Client;
  account?: AccountConnection;
  active: boolean;
  manageableOnly: boolean;
  disabled?: boolean;
  value?: string;
  change: (value: string) => void;
};
type Result =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; rows: readonly { id: string; title: string }[] };

export function PowerUpPicker({ account, active, ...props }: Props) {
  if (
    !active ||
    account?.status !== "connected" ||
    !account.accountId ||
    !twitchCustomPowerUpReadScopes.some((scope) =>
      account.scopes.includes(scope),
    )
  )
    return null;
  return (
    <Choices
      key={JSON.stringify([
        account.accountId,
        account.connectedAt,
        props.manageableOnly,
      ])}
      {...props}
      accountId={account.accountId}
    />
  );
}

function Choices({
  client,
  accountId,
  manageableOnly,
  disabled,
  value,
  change,
}: Omit<Props, "active" | "account"> & { accountId: string }) {
  const [revision, refresh] = useState(0);
  const [result, set] = useState<Result>({ state: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    void client
      .request(
        "/api/accounts/twitch/power-ups",
        { accountId, manageableOnly },
        { signal: controller.signal },
      )
      .then(
        ({ powerUps }) => {
          if (!controller.signal.aborted)
            set({ state: "ready", rows: powerUps });
        },
        () => {
          if (!controller.signal.aborted) set({ state: "failed" });
        },
      );
    return () => controller.abort();
  }, [client, accountId, manageableOnly, revision]);
  const options =
    result.state === "ready"
      ? result.rows.map(({ id, title }) => ({
          key: id,
          label: title,
          searchText: id,
        }))
      : [];
  return (
    <>
      {result.state === "ready" && result.rows.length > 0 ? (
        <SearchPicker
          label="Twitch custom power-up"
          searchLabel="Find power-up"
          disabled={disabled}
          value={options.find((row) => row.key === value)}
          fallback="Choose a power-up"
          options={options}
          onSelect={(item) => change(item.key)}
        />
      ) : (
        <Text
          as="p"
          size="small"
          tone={result.state === "failed" ? "warning" : "muted"}
        >
          {result.state === "loading"
            ? "Loading power-ups…"
            : result.state === "failed"
              ? "Power-up list unavailable. Enter the ID or refresh."
              : manageableOnly
                ? "This application has no manageable power-ups."
                : "No custom power-ups found."}
        </Text>
      )}
      <Button
        variant="quiet"
        size="small"
        disabled={disabled || result.state === "loading"}
        onClick={() => {
          set({ state: "loading" });
          refresh((value) => value + 1);
        }}
      >
        Refresh power-ups
      </Button>
    </>
  );
}
