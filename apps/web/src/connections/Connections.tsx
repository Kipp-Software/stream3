import { AccountRow } from "./AccountRow";
import { PlatformIcon } from "../ui/PlatformIcon";
import { Status } from "../ui/Status";
import { Field, Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { integrationStyles as layout } from "../ui/integration.styles";
import { useLocalAction } from "../ui/useLocalAction";
import { useCallback, useSyncExternalStore } from "react";
import { Check, Smartphone, Plus, Wifi, WifiOff, Copy, X } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { colors, space } from "../ui/tokens.stylex";
import {
  platformNames,
  type ApiAction,
  type AccountConnection,
  type TwitchBotStatus,
  type KickBotStatus,
  type YoutubeBotStatus,
  type AccountProvider,
  type Snapshot,
} from "@stream3/contracts";

export function PlatformAccounts({
  accounts,
  provider,
  twitchBot,
  kickBot,
  youtubeBot,
  run: request,
  disabled,
}: {
  provider?: AccountProvider;
  accounts?: AccountConnection[];
  twitchBot?: TwitchBotStatus;
  kickBot?: KickBotStatus;
  youtubeBot?: YoutubeBotStatus;
  run: ApiAction;
  disabled: boolean;
}) {
  const providers = provider
    ? [provider]
    : (Object.keys(platformNames) as AccountProvider[]);
  const bots = { twitch: twitchBot, kick: kickBot, youtube: youtubeBot };
  return (
    <>
      {providers.map((id) => {
        const channel = accounts?.find((account) => account.provider === id);
        const bot = bots[id];
        return (
          <section key={id} aria-label={`${platformNames[id]} accounts`}>
            <header {...stylex.props(layout.row)}>
              <h2 {...stylex.props(layout.title, styles.identity)}>
                <PlatformIcon platform={id} size={19} decorative />
                {platformNames[id]}
              </h2>
            </header>
            <AccountRow
              accountRole="broadcaster"
              provider={id}
              account={channel}
              request={request}
              disabled={disabled}
            />
            <AccountRow
              accountRole="bot"
              provider={id}
              account={bot}
              request={request}
              disabled={disabled}
              sharedHint={channel?.setupHint}
            />
          </section>
        );
      })}
    </>
  );
}

export type PhonePair = {
  code: string;
  expires: number;
  url: string;
  qr: string;
};
export function PhoneRemote({
  remote,
  devices,
  pair,
  disabled: externallyDisabled,
  run: request,
  onPair,
  pairing = false,
  onCopyPair,
  onDismissPair,
}: {
  remote: Snapshot["remote"];
  devices: Snapshot["devices"];
  pair: PhonePair | null;
  disabled: boolean;
  run: ApiAction;
  onPair: () => void;
  pairing?: boolean;
  onCopyPair: () => void;
  onDismissPair: () => void;
}) {
  const { run, pending: pendingAction } = useLocalAction(request);
  const disabled = externallyDisabled || !!pendingAction || pairing;
  const deadline = pair?.expires;
  const subscribeDeadline = useCallback(
    (notify: () => void) => {
      if (deadline === undefined) return () => {};
      const timer = setTimeout(notify, Math.max(0, deadline - Date.now()));
      return () => clearTimeout(timer);
    },
    [deadline],
  );
  const isExpired = () => deadline !== undefined && Date.now() >= deadline;
  const expired = useSyncExternalStore(subscribeDeadline, isExpired, isExpired);
  const status = !remote.entitled
    ? "Plan inactive"
    : remote.enabled
      ? "Enabled"
      : "Disabled";
  const relay = remote.connected
    ? "Relay connected"
    : remote.url
      ? "Relay offline"
      : "Local simulator · No relay";
  return (
    <section
      {...stylex.props(styles.section)}
      aria-labelledby="phone-remote-title"
    >
      <div {...stylex.props(styles.remoteHeading)}>
        <div {...stylex.props(styles.remoteIdentity)}>
          <Smartphone size={18} aria-hidden="true" />
          <div>
            <h2
              tabIndex={-1}
              data-connection-heading="remote"
              {...stylex.props(styles.title, layout.focusTarget)}
              id="phone-remote-title"
            >
              iPhone remote
            </h2>
            <p {...stylex.props(styles.note)}>
              {remote.enabled ? relay : "Control your show from your iPhone."}
            </p>
          </div>
        </div>
        <Status
          as="output"
          tone={remote.enabled && remote.entitled ? "success" : "muted"}
        >
          {remote.enabled && remote.entitled && <Check size={12} />}
          {status}
        </Status>
        <div {...stylex.props(styles.actions)}>
          <Button
            loading={pendingAction === "Updating remote"}
            size="small"
            type="button"
            disabled={!remote.entitled || disabled}
            onClick={() =>
              run("Updating remote", "/api/remote/config", {
                enabled: !remote.enabled,
              })
            }
          >
            {remote.enabled ? <WifiOff size={13} /> : <Wifi size={13} />}
            {remote.enabled ? "Disable" : "Enable"}
          </Button>
          <Button
            loading={pairing}
            size="small"
            type="button"
            disabled={!remote.enabled || !remote.entitled || disabled}
            onClick={onPair}
          >
            <Plus size={13} />
            {expired ? "Generate new pairing code" : "Pair iPhone"}
          </Button>
        </div>
      </div>
      <div {...stylex.props(styles.remoteMeta)}>
        <span>
          {remote.mode === "test"
            ? "Test mode"
            : remote.entitled
              ? "Remote license active"
              : "Remote license required"}
        </span>
        {remote.mode === "test" && (
          <Button
            loading={pendingAction === "Updating plan"}
            type="button"
            variant="quiet"
            size="small"
            disabled={disabled}
            onClick={() =>
              run("Updating plan", "/api/remote/config", {
                testEntitlement: !remote.entitled,
              })
            }
          >
            {remote.entitled ? "Expire test plan" : "Activate test plan"}
          </Button>
        )}
      </div>
      {expired && (
        <output {...stylex.props(styles.note)}>Pairing code expired.</output>
      )}
      {pair && !expired && (
        <div {...stylex.props(styles.pair)}>
          <img
            {...stylex.props(styles.qr)}
            src={pair.qr}
            alt="Pairing QR code for the stream3 iOS app"
          />
          <div {...stylex.props(styles.pairContent)}>
            <div {...stylex.props(styles.pairHeading)}>
              <h3 {...stylex.props(styles.subtitle)}>Pair your iPhone</h3>
              <Button
                size="small"
                type="button"
                variant="quiet"
                aria-label="Close pairing code"
                title="Close pairing code"
                onClick={onDismissPair}
              >
                <X size={14} />
              </Button>
            </div>
            <p {...stylex.props(styles.note)}>
              Scan in stream3. Code expires at{" "}
              {new Date(pair.expires).toLocaleTimeString()}.
            </p>
            <div {...stylex.props(styles.pairFields)}>
              <Field label="Host address">
                <Input readOnly value={pair.url} />
              </Field>
              <Field label="Pairing code">
                <Input readOnly value={pair.code} />
              </Field>
            </div>
            <Button
              size="small"
              type="button"
              onClick={() => {
                if (Date.now() < pair.expires) onCopyPair();
              }}
            >
              <Copy size={13} />
              Copy pairing link
            </Button>
          </div>
        </div>
      )}
      <div {...stylex.props(styles.phones)}>
        <div {...stylex.props(styles.phonesHeading)}>
          <span>Paired phones</span>
          <span>{devices.length}</span>
        </div>
        {devices.length ? (
          <ul {...stylex.props(styles.list)} aria-label="Paired iPhones">
            {devices.map((device) => (
              <li {...stylex.props(styles.phone)} key={device.id}>
                <div {...stylex.props(styles.phoneName)}>
                  <Smartphone size={14} aria-hidden="true" />
                  <strong
                    {...stylex.props(styles.deviceName)}
                    title={device.name}
                  >
                    {device.name}
                  </strong>
                </div>
                <time
                  {...stylex.props(styles.time)}
                  dateTime={device.createdAt}
                >
                  Paired {new Date(device.createdAt).toLocaleDateString()}
                </time>
                <Button
                  loading={pendingAction === `Revoking ${device.id}`}
                  size="small"
                  type="button"
                  disabled={disabled}
                  aria-label={`Revoke ${device.name}`}
                  onClick={() =>
                    run(`Revoking ${device.id}`, "/api/remote/revoke", {
                      id: device.id,
                    })
                  }
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p {...stylex.props(styles.empty)}>No paired iPhones.</p>
        )}
      </div>
    </section>
  );
}

const styles = stylex.create({
  section: {
    paddingBlock: 0,
    minWidth: 0,
  },
  identity: { display: "flex", alignItems: "center", gap: space.md },
  actions: {
    display: "flex",
    justifyContent: "flex-start",
    flexWrap: "wrap",
    gap: 6,
  },
  remoteHeading: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(190px, 1fr) auto",
      "@media (max-width: 650px)": "minmax(0, 1fr)",
    },
    gap: 12,
    alignItems: "center",
  },
  remoteIdentity: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    minWidth: "0",
  },
  remoteMeta: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    marginBlock: "8px 12px",
    marginInline: "28px 0",
    color: `${colors["--muted"]}`,
    fontSize: "10px",
    flexWrap: "wrap",
    marginLeft: 0,
  },
  pair: {
    display: "grid",
    gridTemplateColumns: {
      default: "112px minmax(0, 1fr)",
      "@media (max-width: 500px)": "minmax(0, 1fr)",
    },
    gap: "16px",
    marginBlock: "14px 12px",
    marginInline: "0",
    paddingBlock: "12px",
    paddingInline: "12px",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: "7px",
    backgroundColor: colors["--input"],
  },
  pairContent: {
    minWidth: "0",
  },
  pairHeading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: "3px",
  },
  pairFields: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 2fr) minmax(90px, 1fr)",
    gap: "10px",
    marginBlock: "8px",
    marginInline: "0",
  },
  phones: {
    marginLeft: 0,
  },
  phonesHeading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    color: `${colors["--muted"]}`,
    fontSize: "10px",
    paddingBlock: "7px",
    paddingInline: "0",
  },
  phone: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(0, 1fr) 145px auto",
      "@media (max-width: 650px)": "minmax(0, 1fr) auto",
    },
    alignItems: "center",
    gap: "12px",
    minHeight: "40px",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  empty: {
    fontSize: 12,
    color: colors["--muted"],
    marginBlock: 0,
    marginInline: 0,
    paddingBlock: 5,
  },
  title: {
    fontSize: 20,
    fontWeight: 500,
    marginBlock: 0,
    marginInline: 0,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: 500,
    marginBlock: 0,
    marginInline: 0,
  },
  note: {
    fontSize: 12,
    lineHeight: 1.5,
    color: `${colors["--muted"]}`,
    marginBlock: 0,
    marginInline: 0,
    overflowWrap: "anywhere",
  },
  qr: {
    width: 112,
    height: 112,
    borderRadius: 4,
    alignSelf: "center",
  },
  list: {
    listStyle: "none",
    paddingBlock: 0,
    paddingInline: 0,
    marginBlock: 0,
    marginInline: 0,
  },
  phoneName: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
  },
  deviceName: {
    fontSize: 12,
    fontWeight: 400,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  time: {
    fontSize: 12,
    color: `${colors["--muted"]}`,
    gridColumn: {
      default: "auto",
      "@media (max-width: 650px)": "1",
    },
    gridRow: {
      default: "auto",
      "@media (max-width: 650px)": "2",
    },
  },
});
