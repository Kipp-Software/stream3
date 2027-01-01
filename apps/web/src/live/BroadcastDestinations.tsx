import {
  Popover,
  PopoverTrigger,
  PopoverPanel,
  PopoverFooter,
} from "../ui/Popover";
import { StatusRegion } from "../ui/StatusRegion";
import { focusStyles } from "../ui/focus.styles";
import { destinationRow } from "../ui/markers.stylex";
import * as stylex from "@stylexjs/stylex";
import { colors, space, shape, type } from "../ui/tokens.stylex";
import { RadioChoices } from "../ui/RadioChoices";
import { Section } from "../ui/Section";
import { Note } from "../ui/Instructions";
import { Checkbox } from "../ui/Checkbox";
import { ActionGroup } from "../ui/ActionGroup";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import {
  ConfirmDialog,
  Dialog,
  DialogFooter,
  dialogLayout,
} from "../ui/Dialog";
import { Field, Input, PasswordInput } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import {
  useCallback,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Crop,
  TriangleAlert,
  Plus,
  Settings2,
  Radio,
  Smartphone,
  Monitor,
  Trash2,
  Square,
} from "lucide-react";
import {
  destinationPresets,
  maxCustomDestinations,
  destinationReadiness,
  canBroadcast,
  formatLabels,
  type AccountConnection,
  type AccountLogin,
  type AccountProvider,
  type ApiRequest,
  type Destination,
  type MultistreamState,
  type ApiInput,
} from "@stream3/contracts";
import {
  BroadcastStatusLabel,
  destinationLabels,
  destinationSummary,
} from "./BroadcastStatus";
import { PlatformIcon } from "./shared";
import { PortraitGuide, BroadcastSetup } from "./BroadcastSetup";
import { YoutubeStudioSetup } from "./YoutubeStudioSetup";
import { VerticalLayoutEditor } from "./VerticalLayoutEditor";

export type DestinationTarget = "choose" | "manual";
type DestinationProps = {
  state: MultistreamState;
  request: ApiRequest;
  online: boolean;
  accounts: AccountConnection[];
  onConnections: () => void;
  renderAccount: (provider: AccountProvider) => ReactNode;
  children?: ReactNode;
  onClose?: () => void;
  openRef?: RefObject<((target?: DestinationTarget) => void) | null>;
  onSelectionPendingChange?: (pending: boolean) => void;
};

type SaveSelection = (
  id: string,
  revision: number,
  write: () => Promise<unknown>,
) => Promise<void>;
type DestinationEditor = {
  destination?: Destination;
  revision: number;
  finalFocus: (outcome: "cancel" | "save" | "remove") => HTMLElement | null;
};

export function BroadcastDestinations(props: DestinationProps) {
  const {
    state,
    request,
    accounts,
    online,
    onClose,
    onSelectionPendingChange,
  } = props;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<DestinationEditor | null>(null);
  const [operationId, setOperationId] = useState("");
  const [error, setError] = useState("");

  // A successful save advances the config revision once. The acknowledgement
  // and the snapshot can arrive in either order. Review needs both.
  const [selection, setSelection] = useState<{
    id: string;
    revision: number | null;
  } | null>(null);
  if (
    selection &&
    selection.revision !== null &&
    state.config.revision >= selection.revision
  )
    setSelection(null);
  const selecting = !!selection;
  const pending = selection?.id ?? operationId;
  const { revision, destinations } = state.config;
  const canAddFirst =
    online &&
    !pending &&
    state.session.state === "idle" &&
    destinations.length === 0;
  useImperativeHandle(
    props.openRef,
    () => (target?: DestinationTarget) => {
      if (target === "manual" && canAddFirst) {
        setEditing({ revision, finalFocus: () => trigger.current });
      } else {
        setOpen(true);
      }
    },
    [canAddFirst, revision],
  );
  useLayoutEffect(() => {
    if (!selecting) return;
    onSelectionPendingChange?.(true);
    return () => onSelectionPendingChange?.(false);
  }, [selecting, onSelectionPendingChange]);
  const saveSelection: SaveSelection = async (id, revision, write) => {
    setSelection({ id, revision: null });
    try {
      await write();
      setSelection({ id, revision: revision + 1 });
    } catch (error) {
      setSelection(null);
      throw error;
    }
  };

  const [logins, setLogins] = useState<
    Partial<Record<AccountProvider, AccountLogin>>
  >({});
  const connect = (provider: AccountProvider) =>
    run(provider, async () => {
      const login = await request("/api/accounts/connect", { provider });
      setLogins((previous) => ({ ...previous, [provider]: login }));
      if (window.stream3) await window.stream3.openExternal(login.url);
      else window.open(login.url, "_blank", "noopener,noreferrer");
    });
  const summary = destinationSummary(state, accounts);
  const issue = online && (error || summary.issue);
  const platforms = summary.targets.filter((item) => item.kind === "account");
  const run = async (id: string, operation: () => Promise<unknown>) => {
    if (!online || pending) return;
    setOperationId(id);
    setError("");
    try {
      await operation();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setOperationId("");
    }
  };
  const authorization = (provider: AccountProvider) => {
    const login = logins[provider];
    const account = accounts.find((item) => item.provider === provider);
    if (!login || (account && canBroadcast(account))) return null;
    if (account?.status !== "authorizing")
      return account?.error ? (
        <Text key={provider} as="p" tone="danger" role="alert">
          {account.error}
        </Text>
      ) : null;
    return (
      <StatusRegion xstyle={styles.login} key={provider}>
        <p>
          Finish signing in with your browser.
          {login.userCode && (
            <>
              {" "}
              Code: <strong>{login.userCode}</strong>
            </>
          )}
        </p>
        <a href={login.url} target="_blank" rel="noopener noreferrer">
          Open sign-in
        </a>
        <Button
          type="button"
          disabled={!online || !!pending}
          onClick={() =>
            void run(provider, () =>
              request("/api/accounts/cancel", {
                provider,
              }),
            )
          }
        >
          Cancel
        </Button>
      </StatusRegion>
    );
  };
  return (
    <section {...stylex.props(styles.root)} aria-label="Broadcast destinations">
      <Popover
        open={open}
        dismissible={!editing}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) onClose?.();
        }}
      >
        <PopoverTrigger
          ref={trigger}
          render={
            <Button variant="quiet" size="small" xstyle={styles.trigger} />
          }
        >
          <Radio size={14} />
          <span {...stylex.props(styles.title)}>Destinations</span>
          {online &&
            platforms.map((item) => (
              <PlatformIcon key={item.id} platform={item.provider} />
            ))}
          {issue && (
            <span {...stylex.props(styles.issue)} title={issue}>
              <TriangleAlert size={13} />
              <span {...stylex.props(styles.truncate)}>{issue}</span>
            </span>
          )}
          <span {...stylex.props(styles.summary)}>
            {!online ? "Studio offline" : pending ? "Updating…" : summary.label}
          </span>
          <ChevronDown size={14} />
        </PopoverTrigger>
        <PopoverPanel title="Destinations" width={420}>
          <DestinationList
            {...props}
            pending={pending}
            error={error}
            onEdit={setEditing}
            onConnect={(provider) => void connect(provider)}
            authorization={authorization}
            onToggle={(destination, enabled) => {
              void run(destination.id, () =>
                state.session.state === "active"
                  ? request("/api/multistream/command", {
                      id: crypto.randomUUID(),
                      issuedAt: Date.now(),
                      action: "destination",
                      review: {
                        attemptId: state.attemptId,
                        activationId:
                          state.activationIds[destination.id] ?? null,
                        revision: state.config.revision,
                      },
                      destinationId: destination.id,
                      active: enabled,
                    })
                  : saveSelection(destination.id, state.config.revision, () =>
                      request("/api/multistream/save", {
                        revision: state.config.revision,
                        destination: { ...destination, enabled },
                      }),
                    ),
              );
            }}
          />
        </PopoverPanel>
      </Popover>
      {editing && (
        <DestinationDialog
          editing={editing}
          config={state.config}
          saveSelection={saveSelection}
          locked={!online || state.session.state !== "idle"}
          request={request}
          accounts={accounts}
          onConnect={(provider) => void connect(provider)}
          authorization={authorization}
          authorizing={!!pending}
          connectionError={error}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

export function DestinationList({
  state,
  accounts,
  online,
  onConnections,
  renderAccount,
  children,
  pending,
  error,
  onEdit,
  onToggle,
  onConnect,
  authorization,
}: Omit<
  DestinationProps,
  "request" | "onClose" | "onSelectionPendingChange"
> & {
  pending: string;
  error: string;
  onEdit: (editing: DestinationEditor) => void;
  onToggle: (destination: Destination, enabled: boolean) => void;
  onConnect: (provider: AccountProvider) => void;
  authorization: (provider: AccountProvider) => ReactNode;
}) {
  const { session, config } = state;
  const observed = session.state === "observed";
  const active = session.state === "active";
  const idle = session.state === "idle";
  const busy = !online || !!pending;
  const list = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const rows = useRef(new Map<string, HTMLSpanElement>());
  const ordered = config.destinations.toSorted(
    (a, b) => Number(a.kind === "manual") - Number(b.kind === "manual"),
  );
  const edit = (trigger: HTMLButtonElement, destination?: Destination) => {
    const index = ordered.findIndex((item) => item.id === destination?.id);
    onEdit({
      destination,
      revision: config.revision,
      finalFocus: (outcome) => {
        if (outcome === "cancel" && trigger.isConnected && !trigger.disabled)
          return trigger;
        if (
          outcome === "save" &&
          destination &&
          rows.current.has(destination.id)
        )
          return rows.current.get(destination.id)!;
        // The acknowledgment can precede the snapshot. All edit buttons are
        // then disabled, but the next or previous destination still has status.
        const adjacent = [
          ...ordered.slice(index + 1),
          ...ordered.slice(0, Math.max(index, 0)).reverse(),
        ];
        for (const item of adjacent) {
          const status = rows.current.get(item.id);
          if (status) return status;
        }
        return add.current && !add.current.disabled
          ? add.current
          : list.current;
      },
    });
  };
  const atLimit =
    config.destinations.filter((item) => item.kind === "manual").length >=
    maxCustomDestinations;
  return (
    <>
      <div
        ref={list}
        tabIndex={-1}
        {...stylex.props(styles.list, focusStyles.visible)}
      >
        {!online ? (
          <Text as="p" tone="muted" size="small">
            Waiting for the studio to reconnect.
          </Text>
        ) : observed ? (
          <Text as="p" size="small" tone="muted">
            A stream is active outside this session. End stream stops that
            broadcast.
          </Text>
        ) : session.state === "failed" ? (
          <Text as="p" tone="danger" role="alert">
            {session.message}
          </Text>
        ) : idle && !config.destinations.some((item) => item.enabled) ? (
          <Text as="p" tone="muted" size="small">
            Choose at least one destination before going live.
          </Text>
        ) : null}
        {ordered.map((item) => {
          const status = state.destinations[item.id];
          const readiness = destinationReadiness(item, accounts);
          const participating = !!status && status.state !== "idle";
          const nativeStopped =
            active && state.nativeDestinationId === item.id && !participating;
          const label = observed
            ? "Not managed"
            : session.state === "starting" && item.enabled
              ? "Connecting"
              : session.state === "stopping" && participating
                ? "Ending…"
                : !idle && participating
                  ? destinationLabels[status.state]
                  : idle && item.enabled
                    ? "Ready"
                    : "Off";
          return (
            <div
              {...stylex.props(destinationRow, styles.destination)}
              key={item.id}
            >
              {item.kind === "account" &&
                (renderAccount(item.provider) ?? <Text>{item.name}</Text>)}
              <div {...stylex.props(styles.row)}>
                {idle && (
                  <Checkbox
                    checked={item.enabled}
                    aria-label={`Include ${item.name}`}
                    disabled={busy}
                    onCheckedChange={(checked) => onToggle(item, checked)}
                  />
                )}
                {item.kind === "manual" && (
                  <Radio size={13} aria-label="Custom RTMP" />
                )}
                <span {...stylex.props(styles.name)} title={item.name}>
                  {item.kind === "manual" ? `${item.name} · ` : ""}
                  {formatLabels[item.feed]}
                </span>
                <DestinationControls
                  name={item.name}
                  id={item.id}
                  rows={rows}
                  list={list}
                  action={
                    active && !nativeStopped
                      ? {
                          key: JSON.stringify([
                            state.attemptId,
                            state.activationIds[item.id],
                            config.revision,
                            participating,
                            state.nativeDestinationId,
                          ]),
                          participating,
                          native: state.nativeDestinationId === item.id,
                          disabled: busy || (!participating && !!readiness),
                          onToggle: () => onToggle(item, !participating),
                        }
                      : null
                  }
                  xstyle={[
                    styles.status,
                    active && status?.state === "sending" && styles.sending,
                    (status?.state === "failed" ||
                      (idle && readiness && item.enabled)) &&
                      styles.warning,
                  ]}
                >
                  {pending === item.id ? (
                    "Updating…"
                  ) : idle && readiness ? (
                    readiness
                  ) : (
                    <BroadcastStatusLabel label={label} />
                  )}
                </DestinationControls>
                {idle &&
                  item.kind === "account" &&
                  (readiness === "Update permissions" ||
                    readiness === "Connect account") && (
                    <Button
                      type="button"
                      size="small"
                      disabled={
                        busy ||
                        accounts.some(
                          (account) =>
                            account.provider === item.provider &&
                            account.status === "authorizing",
                        )
                      }
                      onClick={() => onConnect(item.provider)}
                    >
                      {readiness === "Update permissions"
                        ? "Authorize"
                        : "Connect"}
                    </Button>
                  )}
                {idle && (
                  <IconButton
                    type="button"
                    variant="quiet"
                    xstyle={styles.edit}
                    label={`Edit ${item.name}`}
                    disabled={busy}
                    onClick={(event) => edit(event.currentTarget, item)}
                  >
                    <Settings2 size={13} />
                  </IconButton>
                )}
              </div>
              {nativeStopped ? (
                <Text as="p" tone="muted" size="small">
                  End the session before starting Twitch again.
                </Text>
              ) : active && status && "message" in status ? (
                <Text as="p" tone="danger" size="small">
                  {status.message}
                </Text>
              ) : active && !participating && readiness ? (
                <Text as="p" tone="muted" size="small">
                  {readiness}
                </Text>
              ) : null}
            </div>
          );
        })}
        {children}
        {(["twitch", "youtube", "kick"] as const).map(authorization)}
      </div>
      {error && (
        <Text as="p" tone="danger" role="alert" xstyle={styles.error}>
          {error}
        </Text>
      )}
      {idle && (
        <PopoverFooter spread>
          <Button
            type="button"
            size="small"
            variant="quiet"
            onClick={() => onConnections()}
          >
            Link account <ArrowUpRight size={12} />
          </Button>
          <Button
            ref={add}
            type="button"
            variant="secondary"
            size="small"
            aria-label="Add custom destination"
            title={
              atLimit
                ? "Up to eight custom destinations"
                : "Add custom destination"
            }
            disabled={busy || atLimit}
            onClick={(event) => edit(event.currentTarget)}
          >
            <Plus size={14} /> Custom RTMP
          </Button>
        </PopoverFooter>
      )}
    </>
  );
}

type LiveAction = {
  key: string;
  participating: boolean;
  native: boolean;
  disabled: boolean;
  onToggle: () => void;
};
function DestinationControls({
  id,
  rows,
  list,
  name,
  action,
  xstyle,
  children,
}: {
  id: string;
  rows: RefObject<Map<string, HTMLSpanElement>>;
  list: RefObject<HTMLDivElement | null>;
  name: string;
  action: LiveAction | null;
  xstyle: stylex.StyleXStyles;
  children: ReactNode;
}) {
  const status = useCallback(
    (node: HTMLSpanElement | null) => {
      if (node) rows.current.set(id, node);
      else rows.current.delete(id);
    },
    [id, rows],
  );
  const cancelled = useRef<HTMLButtonElement>(null);
  const [review, setReview] = useState<{
    key: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  if (review && (!action || action.disabled || review.key !== action.key))
    setReview(null);
  const label = action?.participating ? "Stop" : "Start";
  return (
    <>
      <span
        ref={status}
        tabIndex={-1}
        {...stylex.props(xstyle, focusStyles.visible)}
      >
        {children}
      </span>
      {action && (
        <Button
          variant={action.participating ? "danger" : "secondary"}
          size="small"
          aria-label={`${label} ${name}`}
          disabled={action.disabled}
          onClick={(event) => {
            if (action.participating && !action.native) action.onToggle();
            else {
              cancelled.current = null;
              setReview({ key: action.key, trigger: event.currentTarget });
            }
          }}
        >
          {action.participating && <Square size={11} />}
          {label}
        </Button>
      )}
      {review && action && (
        <ConfirmDialog
          title={
            action.participating
              ? `Stop ${name}?`
              : `Start streaming to ${name}?`
          }
          description={
            action.participating
              ? "You can’t restart this destination until the next broadcast."
              : "This destination will receive the live broadcast immediately."
          }
          confirmLabel={
            action.participating ? "Stop streaming" : "Start streaming"
          }
          variant={action.participating ? "danger" : "primary"}
          finalFocus={() =>
            cancelled.current ?? rows.current.get(id) ?? list.current
          }
          onClose={() => {
            cancelled.current = review.trigger;
            setReview(null);
          }}
          onConfirm={() => {
            setReview(null);
            action.onToggle();
          }}
        />
      )}
    </>
  );
}

export function BroadcastProgramActions({
  state,
  request,
  online,
  hostId,
  outputsRunning,
  browse,
  connected,
}: {
  outputsRunning: boolean;
  browse?: () => Promise<string | null>;
  connected: boolean;
  state: MultistreamState;
  request: ApiRequest;
  online: boolean;
  hostId: string;
}) {
  const [panel, setPanel] = useState<"crop" | "setup" | null>(null);
  const locked = state.session.state !== "idle";
  return (
    <>
      <IconButton
        variant="quiet"
        label="Edit portrait crop"
        disabled={!online || locked}
        onClick={() => setPanel("crop")}
      >
        <Crop size={14} />
      </IconButton>
      <IconButton
        variant="quiet"
        label="Broadcast setup"
        disabled={!online}
        onClick={() => setPanel("setup")}
      >
        <Settings2 size={14} />
      </IconButton>
      {panel === "setup" && (
        <BroadcastSetup
          browse={browse}
          key={hostId}
          config={state.config}
          request={request}
          connected={online && connected}
          locked={locked || outputsRunning}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "crop" && (
        <VerticalLayoutEditor
          key={hostId}
          initial={state.config.vertical}
          revision={state.config.revision}
          hostId={hostId}
          request={request}
          onClose={() => setPanel(null)}
        />
      )}
    </>
  );
}

function destinationFields(
  destination: Destination | undefined,
  revision: number,
) {
  const draft: ApiInput<"/api/multistream/save">["destination"] =
    destination ?? {
      id: crypto.randomUUID(),
      name: "Custom RTMP",
      feed: "program",
      enabled: false,
      kind: "manual",
      provider: "custom",
      server: "",
    };
  const youtube = destination?.kind === "account" ? destination.youtube : null;
  return {
    destination,
    revision,
    draft,
    title: youtube?.title ?? "",
    privacy: youtube?.privacy ?? "unlisted",
    audience: youtube ? String(youtube.madeForKids) : "",
  };
}

function DestinationDialog({
  editing,
  config,
  locked,
  saveSelection,
  request,
  accounts,
  onConnect,
  authorization,
  authorizing,
  connectionError,
  onClose,
}: {
  editing: DestinationEditor;
  config: MultistreamState["config"];
  locked: boolean;
  saveSelection: SaveSelection;
  request: ApiRequest;
  accounts: AccountConnection[];
  onConnect: (provider: AccountProvider) => void;
  authorization: (provider: AccountProvider) => ReactNode;
  authorizing: boolean;
  connectionError: string;
  onClose: () => void;
}) {
  const [initial, setInitial] = useState(() =>
    destinationFields(editing.destination, editing.revision),
  );
  const { destination, revision } = initial;
  const current =
    destination &&
    config.destinations.find((item) => item.id === destination.id);
  const removed = !!destination && !current;
  const stale = revision !== config.revision || removed;
  const [draft, setDraft] = useState(initial.draft);
  const [key, setKey] = useState("");
  const [title, setTitle] = useState(initial.title);
  const [privacy, setPrivacy] = useState(initial.privacy);
  const [audience, setAudience] = useState(initial.audience);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const removalFocus = useRef<HTMLElement>(null);
  const outcome = useRef<"cancel" | "save" | "remove">("cancel");
  const blocked = busy || locked || authorizing || stale;
  const reload = () => {
    if (locked || busy || removed) return;
    if (current) {
      const next = destinationFields(current, config.revision);
      setInitial(next);
      setDraft(next.draft);
      setKey("");
      setTitle(next.title);
      setPrivacy(next.privacy);
      setAudience(next.audience);
    } else setInitial({ ...initial, revision: config.revision });
    setError("");
    nameInput.current?.focus();
  };
  const account = accounts.find(
    (item) => item.provider === draft.provider && item.status === "connected",
  );
  const savedKey =
    destination?.kind === "manual" &&
    destination.provider === draft.provider &&
    destination.credentialId;
  const useAccount = draft.kind === "account";
  const [confirmation, setConfirmation] = useState<"discard" | "remove" | null>(
    null,
  );
  if (confirmation === "remove" && !busy && blocked) setConfirmation(null);
  const close = () => {
    const changed =
      key ||
      title !== initial.title ||
      privacy !== initial.privacy ||
      audience !== initial.audience ||
      JSON.stringify(draft) !== JSON.stringify(initial.draft);
    if (changed) setConfirmation("discard");
    else onClose();
  };

  const run = async (operation: () => Promise<unknown>) => {
    if (blocked) return;
    setBusy(true);
    setError("");
    try {
      await saveSelection(draft.id, revision, operation);
      outcome.current = confirmation === "remove" ? "remove" : "save";
      onClose();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = (item: Destination) =>
    void run(() =>
      request("/api/multistream/remove", { revision, id: item.id }),
    );
  return (
    <Dialog
      title={
        destination
          ? `Edit ${destinationPresets[destination.provider].name}`
          : "Add custom destination"
      }
      onClose={close}
      finalFocus={() => editing.finalFocus(outcome.current)}
      busy={busy}
      xstyle={dialogLayout.column}
    >
      <form
        {...stylex.props(styles.form)}
        onSubmit={(event) => {
          event.preventDefault();
          void run(() =>
            request("/api/multistream/save", {
              revision,
              destination:
                draft.kind === "manual"
                  ? { ...draft, ...(key ? { streamKey: key } : {}) }
                  : {
                      ...draft,
                      youtube:
                        draft.provider === "youtube"
                          ? draft.feed === "dual"
                            ? draft.youtube
                            : {
                                title: title.trim(),
                                privacy,
                                madeForKids: audience === "true",
                              }
                          : null,
                    },
            }),
          );
        }}
      >
        <div {...stylex.props(dialogLayout.scroll)}>
          {draft.kind === "account" ? (
            <div {...stylex.props(styles.account)}>
              <p {...stylex.props(styles.identity)}>
                <PlatformIcon platform={draft.provider} />{" "}
                {account?.displayName ?? "Connect this account to broadcast."}
              </p>
              {account && account.accountId !== draft.accountId && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setDraft({ ...draft, accountId: account.accountId! })
                  }
                >
                  Use this account
                </Button>
              )}
              <Text as="p" tone="muted" size="small">
                {account && canBroadcast(account)
                  ? "Ready to broadcast · no stream key required."
                  : "Allow stream3 to broadcast using your account."}
              </Text>
              {(!account || !canBroadcast(account)) && (
                <Button
                  type="button"
                  disabled={
                    busy ||
                    locked ||
                    authorizing ||
                    accounts.some(
                      (item) =>
                        item.provider === draft.provider &&
                        item.status === "authorizing",
                    )
                  }
                  onClick={() => onConnect(draft.provider)}
                >
                  {account
                    ? "Update permissions"
                    : `Connect ${destinationPresets[draft.provider].name}`}
                </Button>
              )}
              {authorization(draft.provider)}
              {connectionError && (
                <Text as="p" tone="danger" role="alert">
                  {connectionError}
                </Text>
              )}
            </div>
          ) : (
            <>
              <Field label="Server URL">
                <Input
                  required
                  spellCheck={false}
                  autoCapitalize="none"
                  value={draft.server}
                  placeholder="rtmps://…"
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({ ...draft, server: event.target.value })
                  }
                />
              </Field>
              <Field label="Stream key">
                <PasswordInput
                  secretLabel="stream key"
                  autoComplete="new-password"
                  required={!savedKey}
                  maxLength={2048}
                  value={key}
                  placeholder={
                    savedKey
                      ? "Saved securely · leave blank to keep"
                      : "Paste your stream key"
                  }
                  disabled={busy}
                  onChange={(event) => setKey(event.target.value)}
                />
              </Field>
            </>
          )}
          <Field label="Name">
            <Input
              ref={nameInput}
              required
              maxLength={80}
              value={draft.name}
              disabled={busy}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
            />
          </Field>
          <RadioChoices
            label="Broadcast format"
            name="destination-format"
            value={draft.feed}
            disabled={busy}
            onValueChange={(feed) => setDraft({ ...draft, feed })}
            options={(
              [
                {
                  feed: "program",
                  title: "Landscape",
                  description: "Program video and audio",
                  icon: Monitor,
                },
                {
                  feed: "portrait",
                  title: formatLabels.portrait,
                  description: "Uses the portrait layout at Program quality",
                  icon: Smartphone,
                },
                {
                  feed: "vertical",
                  title: "Portrait crop",
                  description:
                    "Uses the portrait layout with separate video settings",
                  icon: Smartphone,
                },
                ...(draft.provider === "twitch" ||
                (draft.provider === "youtube" && useAccount)
                  ? [
                      {
                        feed: "dual" as const,
                        title: "Landscape + portrait",
                        description: "Paired feeds for supported accounts",
                        icon: Monitor,
                      },
                    ]
                  : []),
              ] satisfies {
                feed: Destination["feed"];
                title: string;
                description: string;
                icon: typeof Monitor;
              }[]
            ).map(({ feed, title, description, icon: Icon }) => ({
              value: feed,
              label: title,
              description,
              icon: <Icon size={16} aria-hidden="true" />,
            }))}
          />
          {(draft.feed === "dual" || draft.feed === "portrait") && (
            <Section title="Portrait settings" open={false}>
              <PortraitGuide
                twitch={draft.feed === "dual" && draft.provider === "twitch"}
              />
            </Section>
          )}
          {draft.kind === "account" &&
            draft.provider === "youtube" &&
            draft.feed === "dual" && (
              <YoutubeStudioSetup
                key={draft.accountId}
                request={request}
                accountId={draft.accountId}
                value={draft.youtube ?? null}
                disabled={busy}
                onChange={(youtube) =>
                  setDraft((previous) =>
                    previous.kind === "account"
                      ? { ...previous, youtube }
                      : previous,
                  )
                }
              />
            )}
          {draft.feed === "vertical" && (
            <Note>
              Configure regions in <b>Program → Edit portrait crop</b>. All
              viewers receive the same portrait layout.
            </Note>
          )}
          {useAccount &&
            draft.provider === "youtube" &&
            draft.feed !== "dual" && (
              <>
                <Field label="Broadcast title">
                  <Input
                    required
                    maxLength={100}
                    value={title}
                    disabled={busy}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </Field>
                <Field label="Visibility">
                  <Select
                    value={privacy}
                    disabled={busy}
                    onValueChange={(selectedValue) =>
                      setPrivacy(selectedValue as typeof privacy)
                    }
                    options={[
                      {
                        value: "unlisted",
                        label: "Unlisted · anyone with the link",
                      },
                      {
                        value: "public",
                        label: "Public · visible to everyone",
                      },
                      { value: "private", label: "Private" },
                    ]}
                  />
                </Field>
                <Field label="Audience">
                  <Select
                    required
                    value={audience}
                    disabled={busy}
                    onValueChange={(selectedValue) =>
                      setAudience(selectedValue)
                    }
                    options={[
                      {
                        value: "",
                        label: "Choose an audience",
                        disabled: true,
                      },
                      { value: "false", label: "Not made for kids" },
                      { value: "true", label: "Made for kids" },
                    ]}
                  />
                </Field>
                <Text as="p" tone="muted" size="small">
                  <b>Go live</b> creates the broadcast. <b>End stream</b> ends
                  it.
                </Text>
              </>
            )}
          <Section title="Connection details" open={false}>
            <Text as="p" tone="muted" size="small">
              {useAccount
                ? "Credentials are retrieved securely when you go live."
                : "Use the server URL and key from your platform’s dashboard."}{" "}
              Each destination uses additional upload bandwidth.
            </Text>
          </Section>
        </div>
        <DialogFooter>
          {stale && !busy && (
            <>
              <Text as="output" paragraph tone="muted" size="small">
                {removed
                  ? "This destination was removed. Copy any edits before closing."
                  : current
                    ? "Broadcast settings changed. Loading updated settings will discard your edits."
                    : "Broadcast settings changed. Update the setup to keep editing this new destination."}
              </Text>
              {!removed && (
                <Button
                  type="button"
                  disabled={locked || authorizing}
                  onClick={reload}
                >
                  {current ? "Load updated settings" : "Use updated setup"}
                </Button>
              )}
            </>
          )}
          {locked && (
            <Text as="p" tone="muted" size="small">
              Editing requires an idle, connected studio.
            </Text>
          )}
          {error && confirmation !== "remove" && (
            <Text as="p" tone="danger" role="alert">
              {error}
            </Text>
          )}
          <ActionGroup>
            {destination && (
              <Button
                ref={removeButton}
                type="button"
                variant="danger"
                disabled={blocked}
                onClick={() => {
                  if (destination.kind === "account") remove(destination);
                  else {
                    removalFocus.current = nameInput.current;
                    setError("");
                    setConfirmation("remove");
                  }
                }}
              >
                <Trash2 size={13} />{" "}
                {destination.kind === "account" ? "Disable" : "Remove"}
              </Button>
            )}
            <span {...stylex.props(styles.spacer)} />
            <Button type="button" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              loading={busy && confirmation !== "remove"}
              type="submit"
              variant="primary"
              disabled={
                blocked ||
                (draft.kind === "account" &&
                  (!account ||
                    account.accountId !== draft.accountId ||
                    (draft.provider === "youtube" &&
                      draft.feed === "dual" &&
                      !draft.youtube?.studio)))
              }
            >
              Save
            </Button>
          </ActionGroup>
        </DialogFooter>
      </form>
      {confirmation === "discard" && (
        <ConfirmDialog
          title="Discard changes to this destination?"
          description="You’ll lose your unsaved edits."
          confirmLabel="Discard changes"
          onClose={() => setConfirmation(null)}
          onConfirm={onClose}
        />
      )}
      {confirmation === "remove" && destination && (
        <ConfirmDialog
          title={`Remove ${destination.name}?`}
          description="This removes the custom destination from your broadcast setup."
          confirmLabel="Remove destination"
          busy={busy}
          disabled={blocked}
          error={error}
          finalFocus={() =>
            outcome.current === "remove" ? false : removalFocus.current
          }
          onClose={() => {
            removalFocus.current = removeButton.current;
            setConfirmation(null);
            setError("");
          }}
          onConfirm={() => remove(destination)}
        />
      )}
    </Dialog>
  );
}

const styles = stylex.create({
  root: {
    minWidth: 0,
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  trigger: {
    width: "100%",
    minHeight: 32,
    paddingInline: space.lg,
    gap: space.md,
    justifyContent: "flex-start",
    borderWidth: 0,
    borderRadius: 0,
    whiteSpace: "nowrap",
    backgroundColor: {
      default: "transparent",
      ":hover": colors["--hover"],
      ":is([data-popup-open])": colors["--hover"],
    },
  },
  title: { color: colors["--text"], fontSize: type.body, fontWeight: 500 },
  summary: {
    marginInlineStart: "auto",
    overflow: "hidden",
    textOverflow: "ellipsis",
    flexShrink: 0,
    maxWidth: "45%",
    fontVariantNumeric: "tabular-nums",
  },
  issue: {
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    color: colors["--warning"],
    minWidth: 0,
  },
  truncate: { overflow: "hidden", textOverflow: "ellipsis" },
  list: {
    overflowY: "auto",
    minHeight: 0,
    paddingBlock: space.sm,
    paddingInline: space.md,
    overflowWrap: "anywhere",
  },
  error: { paddingInline: space.lg, overflowWrap: "anywhere" },
  destination: {
    minWidth: 0,
    borderRadius: shape.control,
    backgroundColor: {
      default: "transparent",
      ":hover": colors["--raised"],
      ":focus-within": colors["--raised"],
    },
  },
  edit: {
    flexShrink: 0,
    width: 28,
    height: 28,
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover", destinationRow)]: 1,
      [stylex.when.ancestor(":focus-within", destinationRow)]: 1,
      "@media (hover: none)": 1,
    },
    transform: {
      default: "translateX(4px)",
      [stylex.when.ancestor(":hover", destinationRow)]: "translateX(0)",
      [stylex.when.ancestor(":focus-within", destinationRow)]: "translateX(0)",
      "@media (hover: none)": "translateX(0)",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    minHeight: 33,
    paddingBlock: space.xs,
    paddingInline: space.md,
    fontSize: type.body,
  },
  name: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  warning: { color: colors["--warning"] },
  status: {
    maxWidth: 140,
    fontSize: type.label,
    color: colors["--muted"],
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  sending: { color: colors["--accent"] },
  login: {
    paddingBlock: space.md,
    paddingInline: space.md,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    fontSize: type.body,
    marginTop: space.md,
  },
  account: {
    paddingBlock: space.md,
    paddingInline: space.md,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    fontSize: type.body,
  },
  identity: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    marginBlock: 0,
    marginInline: 0,
  },

  form: { display: "flex", flexDirection: "column", minHeight: 0 },
  spacer: { flex: 1 },
});
