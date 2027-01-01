import { AudienceHistory } from "./AudienceHistory";
import { LocalUserGroups } from "./LocalUserGroups";
import {
  type AccountConnection,
  type AccountProvider,
  audienceInteractions,
  audienceQuestionError,
  audienceProviders,
  youtubePollLimits,
  youtubePollError,
  rewardTitleLength,
} from "@stream3/contracts";
import { ProviderTabs, providerNames } from "../../ui/ProviderTabs";
import { useCallback, useRef, useState, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Gift,
  ChartNoAxesColumnIncreasing,
  Trophy,
  RefreshCw,
  Plus,
  Play,
  Pause,
  Check,
  X,
  ChevronRight,
  Workflow,
} from "lucide-react";
import { type Stream3Client } from "@stream3/client";
import {
  useAudienceResource,
  audienceResourceData,
} from "./useAudienceResource";
import type {
  AudienceResources,
  AudienceQuery,
  AutomationDefinition,
  AutomationPlatformOperation,
} from "@stream3/contracts";
import { Button, IconButton } from "../../ui/Button";
import { Field, Input } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { Status as StatusLabel } from "../../ui/Status";
import { Text } from "../../ui/Text";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { Section } from "../../ui/Section";
import { Fieldset } from "../../ui/Fieldset";
import { colors, space } from "../../ui/tokens.stylex";
import { sharingStyles } from "../sharing/sharing.styles";
import { automationForm } from "../form.styles";
import { AutomationBadge, AutomationIndicator } from "../appearance";

type Reward = AudienceResources["rewards"][number];
type SectionName = Exclude<AudienceQuery["section"], "redemptions">;
const empty: AudienceResources = {
  rewards: [],
  polls: [],
  predictions: [],
  redemptions: [],
};
export function rewardLinkedActions(
  definitions: readonly AutomationDefinition[],
  rewardId: string,
  provider: "twitch" | "kick" = "twitch",
) {
  return definitions.filter(
    (definition) =>
      definition.triggers.some(
        (trigger) =>
          trigger.type === "event" &&
          trigger.event === "reward" &&
          (!trigger.source || trigger.source === provider),
      ) &&
      definition.conditions.some(
        (condition) =>
          (condition.field === "reward_id" || condition.field === "rewardId") &&
          condition.operator === "equals" &&
          condition.value === rewardId,
      ),
  );
}
type AudienceProps = {
  client: Stream3Client;
  active: boolean;
  online: boolean;
  accounts: readonly AccountConnection[];
  definitions: readonly AutomationDefinition[];
  canCreateAction?: boolean;
  onSelectAction: (id: string) => void;
  onCreateRewardAction: (reward: Reward, provider: "twitch" | "kick") => void;
};
export function AudienceWorkspace(props: AudienceProps) {
  const [view, setView] = useState<"groups" | "history" | "platform">(
    "platform",
  );
  const [section, setSection] = useState<SectionName>("rewards");
  const [preferred, setPreferred] = useState<AccountProvider>("twitch");
  const connected = props.accounts
    .filter((account) => account.status === "connected")
    .map((account) => account.provider);
  const providers = audienceProviders[section].filter((provider) =>
    connected.includes(provider),
  );
  const selected =
    providers.find((provider) => provider === preferred) ?? providers[0];
  return (
    <>
      <SegmentedControl
        label="Audience workspace"
        value={view}
        onValueChange={setView}
        options={[
          { value: "platform", label: "Platform resources" },
          { value: "groups", label: "User groups" },
          { value: "history", label: "History & loyalty" },
        ]}
      />
      {view === "history" && props.active && (
        <AudienceHistory
          client={props.client}
          accounts={props.accounts}
          online={props.online}
        />
      )}
      <div hidden={view !== "groups"} {...stylex.props(styles.providerPanel)}>
        <LocalUserGroups
          client={props.client}
          active={props.active && view === "groups"}
          online={props.online}
        />
      </div>
      <div hidden={view !== "platform"} {...stylex.props(styles.providerPanel)}>
        {!selected && (
          <Text tone="muted">
            Connect{" "}
            {audienceProviders[section]
              .map((provider) => providerNames[provider])
              .join(" or ")}{" "}
            to manage {section}.
          </Text>
        )}
        {(["twitch", "youtube", "kick"] as const).map((provider) => (
          <div
            key={`${provider}:${props.accounts.find((account) => account.provider === provider)?.accountId ?? ""}`}
            hidden={provider !== (selected ?? "twitch")}
            {...stylex.props(styles.providerPanel)}
          >
            <AudienceProviderWorkspace
              {...props}
              provider={provider}
              section={section}
              setSection={setSection}
              providerTabs={
                <ProviderTabs
                  value={selected ?? "twitch"}
                  providers={providers}
                  onValueChange={setPreferred}
                  label="Audience provider"
                />
              }
              active={
                props.active && view === "platform" && provider === selected
              }
            />
          </div>
        ))}
      </div>
    </>
  );
}
function AudienceProviderWorkspace({
  client,
  provider,
  section,
  setSection,
  providerTabs,
  active,
  online,
  definitions,
  canCreateAction = true,
  onSelectAction,
  onCreateRewardAction,
}: AudienceProps & {
  provider: AccountProvider;
  section: SectionName;
  setSection: (section: SectionName) => void;
  providerTabs: ReactNode;
}) {
  const rewardProvider = provider === "kick" ? "kick" : "twitch";
  const pollProvider = provider === "youtube" ? "youtube" : "twitch";
  const [revision, setRevision] = useState(0);
  const rewards = useAudienceResource(
    client,
    { provider: rewardProvider, section: "rewards" },
    active && online && section === "rewards",
    revision,
  );
  const polls = useAudienceResource(
    client,
    { provider: pollProvider, section: "polls" },
    active && online && section === "polls",
    revision,
  );
  const predictions = useAudienceResource(
    client,
    { provider: "twitch", section: "predictions" },
    active && online && section === "predictions",
    revision,
  );
  const resource = { rewards, polls, predictions }[section];
  const rewardData = audienceResourceData(rewards);
  const pollData = audienceResourceData(polls);
  const predictionData = audienceResourceData(predictions);
  const catalog: AudienceResources = {
    rewards:
      rewardData?.section === "rewards" ? rewardData.data : empty.rewards,
    polls: pollData?.section === "polls" ? pollData.data : empty.polls,
    predictions:
      predictionData?.section === "predictions"
        ? predictionData.data
        : empty.predictions,
    redemptions: empty.redemptions,
  };
  const loading = resource.status === "loading";
  const canManage = resource.status === "ready" && resource.data.canManage;
  const [busy, setBusy] = useState(false);
  const [mutationError, setError] = useState("");
  const error =
    mutationError || (resource.status === "failed" ? resource.error : "");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState<Record<SectionName, boolean>>({
    rewards: false,
    polls: false,
    predictions: false,
  });
  const closeCreation = (section: SectionName) =>
    setCreating((current) => ({ ...current, [section]: false }));
  const pending = useRef(false);
  const execute = useCallback(
    async (operation: AutomationPlatformOperation) => {
      if (pending.current) return false;
      pending.current = true;
      setBusy(true);
      setError("");
      setNotice("");
      try {
        await client.request("/api/accounts/audience/control", {
          id: crypto.randomUUID(),
          issuedAt: Date.now(),
          operation,
        });
        setNotice(`${providerNames[operation.provider]} confirmed`);
        setRevision((value) => value + 1);
        return true;
      } catch (error: unknown) {
        setError(
          error instanceof Error
            ? error.message
            : "Change not confirmed. Check the provider before trying again.",
        );
        return false;
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [client],
  );
  const disabled =
    !active ||
    !online ||
    busy ||
    loading ||
    resource.status !== "ready" ||
    !canManage;
  const occupied =
    section === "polls"
      ? catalog.polls.some((poll) => poll.status === "ACTIVE")
      : section === "predictions"
        ? catalog.predictions.some(
            (prediction) =>
              prediction.status === "ACTIVE" || prediction.status === "LOCKED",
          )
        : false;
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.toolbar)}>
        <SegmentedControl
          label="Audience resources"
          value={section}
          onValueChange={(value) => {
            setSection(value);
            setNotice("");
            setError("");
          }}
          options={[
            {
              value: "rewards",
              label: (
                <>
                  <Gift size={14} /> Rewards
                </>
              ),
            },
            {
              value: "polls",
              label: (
                <>
                  <ChartNoAxesColumnIncreasing size={14} /> Polls
                </>
              ),
            },
            {
              value: "predictions",
              label: (
                <>
                  <Trophy size={14} /> Predictions
                </>
              ),
            },
          ]}
        />
        <div {...stylex.props(styles.actions)}>
          {providerTabs}
          <Button
            size="small"
            disabled={disabled || occupied}
            title={
              occupied
                ? section === "polls"
                  ? "End the current poll first"
                  : "Resolve the current prediction first"
                : undefined
            }
            onClick={() =>
              setCreating((current) => ({
                ...current,
                [section]: !current[section],
              }))
            }
          >
            <Plus size={14} />
            {section === "rewards"
              ? "New reward"
              : section === "polls"
                ? "New poll"
                : "New prediction"}
          </Button>
          <IconButton
            label="Refresh audience resources"
            disabled={!online || busy || loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            <RefreshCw size={14} />
          </IconButton>
        </div>
      </div>
      {!online && (
        <Text tone="warning">
          Reconnect stream3 to manage audience interactions.
        </Text>
      )}
      {resource.status === "ready" && online && !error && !canManage && (
        <Text tone="warning">
          Reconnect {providerNames[provider]} in Connections to manage {section}
          .
        </Text>
      )}
      {error && (
        <Text role="alert" tone="danger">
          {error}
        </Text>
      )}
      {notice && (
        <StatusLabel as="output" tone="success">
          <Check size={13} />
          {notice}
        </StatusLabel>
      )}
      <section
        aria-label="Audience resources list"
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The independently scrolling resource region must be reachable for keyboard scrolling.
        tabIndex={0}
        {...stylex.props(styles.scroll)}
      >
        {(["rewards", "polls", "predictions"] as const).map((kind) => (
          <Fieldset
            key={kind}

            aria-label={
              kind === "rewards"
                ? "New reward form"
                : kind === "polls"
                  ? "New poll form"
                  : "New prediction form"
            }
            hidden={kind !== section || !creating[kind]}
          >
            <Fieldset disabled={disabled || occupied || kind !== section}>
              {kind === "rewards" ? (
                <RewardForm
                  provider={rewardProvider}
                  submit={async (operation) => {
                    if (await execute(operation)) closeCreation(kind);
                  }}
                  cancel={() => closeCreation(kind)}
                />
              ) : (
                <QuestionForm
                  provider={pollProvider}
                  kind={kind}
                  submit={async (operation) => {
                    if (await execute(operation)) closeCreation(kind);
                  }}
                  cancel={() => closeCreation(kind)}
                />
              )}
            </Fieldset>
          </Fieldset>
        ))}
        {loading && (
          <Text as="output" tone="muted">
            Loading…
          </Text>
        )}
        {!loading && !error && catalog[section].length === 0 && (
          <Text tone="muted">
            {section === "rewards"
              ? "No channel rewards"
              : section === "polls"
                ? "No recent polls"
                : "No recent predictions"}
          </Text>
        )}
        <div {...stylex.props(sharingStyles.list)}>
          <div hidden={section !== "rewards"}>
            {catalog.rewards.map((reward) => (
              <RewardRow
                key={reward.id}
                provider={rewardProvider}
                reward={reward}
                active={active && online && section === "rewards"}
                client={client}
                disabled={disabled}
                canCreateAction={canCreateAction && online && !busy}
                definitions={definitions}
                onSelectAction={onSelectAction}
                onCreateRewardAction={onCreateRewardAction}
                execute={execute}
              />
            ))}
          </div>
          <div hidden={section !== "polls"}>
            {catalog.polls.map((poll) => (
              <Section
                key={poll.id}
                title={
                  <span {...stylex.props(styles.heading)}>
                    <ChartNoAxesColumnIncreasing size={15} />
                    {poll.title}
                    <Status value={poll.status} />
                  </span>
                }
                open={poll.status === "ACTIVE"}
              >
                <div {...stylex.props(styles.results)}>
                  {poll.choices.map((choice) => (
                    <div key={choice.id} {...stylex.props(styles.result)}>
                      <Text>{choice.title}</Text>
                      <Text tone="muted">
                        {choice.votes === null
                          ? "Votes unavailable"
                          : `${choice.votes.toLocaleString()} votes`}
                      </Text>
                    </div>
                  ))}
                </div>
                <div {...stylex.props(styles.actions)}>
                  {poll.status === "ACTIVE" && (
                    <Button
                      size="small"
                      disabled={disabled}
                      onClick={() =>
                        void execute(
                          pollProvider === "youtube"
                            ? {
                                type: "poll-end",
                                provider: "youtube",
                                pollId: poll.id,
                              }
                            : {
                                type: "poll-end",
                                provider: "twitch",
                                pollId: poll.id,
                                status: "terminated",
                              },
                        )
                      }
                    >
                      <Check size={13} />
                      End voting
                    </Button>
                  )}
                  {pollProvider === "twitch" && poll.status === "ACTIVE" && (
                    <Button
                      size="small"
                      variant="quiet"
                      disabled={disabled}
                      onClick={() =>
                        void execute({
                          type: "poll-end",
                          provider: "twitch",
                          pollId: poll.id,
                          status: "archived",
                        })
                      }
                    >
                      Archive
                    </Button>
                  )}
                </div>
              </Section>
            ))}
          </div>
          <div hidden={section !== "predictions"}>
            {catalog.predictions.map((prediction) => (
              <PredictionRow
                key={prediction.id}
                prediction={prediction}
                disabled={disabled}
                execute={execute}
              />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
function Status({ value }: { value: string }) {
  const active = value === "ACTIVE" || value === "UNFULFILLED";
  return (
    <AutomationIndicator
      tone={
        active
          ? "success"
          : value === "LOCKED" || value === "PAUSED"
            ? "warning"
            : "neutral"
      }
      icon={
        active ? Play : value === "LOCKED" || value === "PAUSED" ? Pause : Check
      }
      label={value[0] + value.slice(1).toLowerCase().replaceAll("_", " ")}
    />
  );
}
function RewardRow({
  provider,
  active,
  reward,
  client,
  disabled,
  canCreateAction,
  definitions,
  onSelectAction,
  onCreateRewardAction,
  execute,
}: {
  provider: "twitch" | "kick";
  active: boolean;
  reward: Reward;
  client: Stream3Client;
  disabled: boolean;
  canCreateAction: boolean;
  definitions: readonly AutomationDefinition[];
  onSelectAction: (id: string) => void;
  onCreateRewardAction: (reward: Reward, provider: "twitch" | "kick") => void;
  execute: (operation: AutomationPlatformOperation) => Promise<boolean>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  const resource = useAudienceResource(
    client,
    { provider, section: "redemptions", rewardId: reward.id },
    active && expanded && reward.manageable !== false,
    revision,
  );
  const data = audienceResourceData(resource);
  const redemptions =
    data?.section === "redemptions" ? data.data : empty.redemptions;
  const error = resource.status === "failed" ? resource.error : "";
  const loading = resource.status === "loading";
  const redemptionDisabled =
    disabled || resource.status !== "ready" || !resource.data.canManage;
  const linked = rewardLinkedActions(definitions, reward.id, provider);
  return (
    <Section
      expanded={expanded}
      onExpandedChange={setExpanded}
      title={
        <span {...stylex.props(styles.heading)}>
          <Gift size={15} />
          <span {...stylex.props(sharingStyles.name)}>{reward.title}</span>
          <Text size="small" tone="muted">
            {reward.cost.toLocaleString()} points
          </Text>
          <AutomationBadge
            kind={{
              entity: "definition",
              type: reward.enabled ? "enabled" : "disabled",
            }}
          />
          {reward.paused && <Status value="PAUSED" />}
        </span>
      }
    >
      <div {...stylex.props(styles.actions)}>
        <StatusLabel tone={reward.manageable !== false ? "success" : "muted"}>
          {reward.manageable === null
            ? "Kick checks app ownership when saving"
            : reward.manageable
              ? "Managed by stream3"
              : "Managed by another app"}
        </StatusLabel>
        <Button
          size="small"
          disabled={!canCreateAction}
          onClick={() => onCreateRewardAction(reward, provider)}
        >
          <Plus size={13} />
          Link new action
        </Button>
        {reward.manageable !== false && (
          <>
            <Button
              size="small"
              disabled={disabled}
              onClick={() => setEditing(!editing)}
            >
              Edit reward
            </Button>
            <Button
              size="small"
              disabled={disabled}
              onClick={() =>
                void execute({
                  type: "reward-update",
                  provider,
                  rewardId: reward.id,
                  title: reward.title,
                  cost: reward.cost,
                  prompt: reward.prompt,
                  enabled: reward.enabled,
                  paused: !reward.paused,
                })
              }
            >
              {reward.paused ? <Play size={13} /> : <Pause size={13} />}
              {reward.paused ? "Resume" : "Pause"}
            </Button>
          </>
        )}
      </div>
      {linked.map((definition) => (
        <Button
          key={definition.id}
          size="small"
          variant="quiet"
          onClick={() => onSelectAction(definition.id)}
        >
          <Workflow size={13} />
          {definition.name}
          <ChevronRight size={13} />
        </Button>
      ))}
      {editing && (
        <Fieldset disabled={disabled}>
          <RewardForm
            provider={provider}
            reward={reward}
            submit={async (op) => {
              if (await execute(op)) setEditing(false);
            }}
            cancel={() => setEditing(false)}
          />
        </Fieldset>
      )}
      {error && (
        <Text tone="danger" role="alert">
          {error}
        </Text>
      )}
      {reward.manageable !== false && (
        <>
          <div {...stylex.props(styles.toolbar)}>
            <Text size="small" tone="muted">
              Pending redemptions{" "}
              {redemptions.length === 50 ? "50+" : `(${redemptions.length})`}
            </Text>
            <IconButton
              title="Refresh redemptions"
              label={`Refresh ${reward.title} redemptions`}
              disabled={disabled || loading}
              onClick={() => setRevision((value) => value + 1)}
            >
              <RefreshCw size={13} />
            </IconButton>
          </div>
          {redemptions.map((redemption) => (
            <div key={redemption.id} {...stylex.props(sharingStyles.entry)}>
              <div {...stylex.props(sharingStyles.content)}>
                <Text>{redemption.user}</Text>
                {redemption.input && (
                  <Text size="small" tone="muted">
                    {redemption.input}
                  </Text>
                )}
              </div>
              <Button
                size="small"
                disabled={redemptionDisabled}
                onClick={async () => {
                  if (
                    await execute({
                      type: "reward-redemption",
                      provider,
                      rewardId: reward.id,
                      redemptionId: redemption.id,
                      status: "fulfilled",
                    })
                  )
                    setRevision((value) => value + 1);
                }}
              >
                <Check size={13} />
                Fulfill
              </Button>
              <Button
                size="small"
                variant="danger"
                disabled={redemptionDisabled}
                onClick={async () => {
                  if (
                    await execute({
                      type: "reward-redemption",
                      provider,
                      rewardId: reward.id,
                      redemptionId: redemption.id,
                      status: "canceled",
                    })
                  )
                    setRevision((value) => value + 1);
                }}
              >
                Refund
              </Button>
            </div>
          ))}
        </>
      )}
    </Section>
  );
}
function RewardForm({
  provider,
  reward,
  submit,
  cancel,
}: {
  provider: "twitch" | "kick";
  reward?: Reward;
  submit: (op: AutomationPlatformOperation) => Promise<void>;
  cancel: () => void;
}) {
  const [title, setTitle] = useState(
    reward?.title ?? "Choose my next challenge",
  );
  const [cost, setCost] = useState(reward?.cost ?? 500);
  const [prompt, setPrompt] = useState(reward?.prompt ?? "");
  return (
    <div {...stylex.props(styles.form)}>
      <Field label="Reward" layout="row" xstyle={automationForm.field}>
        <Input
          value={title}
          maxLength={rewardTitleLength[provider]}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      <NumberField
        xstyle={automationForm.number}
        label="Cost"
        unit="points"
        min={1}
        max={1000000000}
        step={100}
        value={cost}
        change={setCost}
      />
      <Field label="Prompt" layout="row" xstyle={automationForm.field}>
        <Input
          value={prompt}
          maxLength={200}
          placeholder="Optional viewer instruction"
          onChange={(event) => setPrompt(event.target.value)}
        />
      </Field>
      <div {...stylex.props(styles.actions)}>
        <Button
          size="small"
          variant="primary"
          disabled={!title.trim()}
          onClick={() =>
            void submit(
              reward
                ? {
                    type: "reward-update",
                    provider,
                    rewardId: reward.id,
                    title: title.trim(),
                    cost,
                    prompt,
                    enabled: reward.enabled,
                    paused: reward.paused,
                  }
                : {
                    type: "reward-create",
                    provider,
                    title: title.trim(),
                    cost,
                    prompt,
                    enabled: true,
                  },
            )
          }
        >
          {`${reward ? "Save to" : "Create on"} ${providerNames[provider]}`}
        </Button>
        <Button size="small" variant="quiet" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
function QuestionForm({
  provider,
  kind,
  submit,
  cancel,
}: {
  provider: "twitch" | "youtube";
  kind: "polls" | "predictions";
  submit: (op: AutomationPlatformOperation) => Promise<void>;
  cancel: () => void;
}) {
  const youtube = provider === "youtube" && kind === "polls";
  const limits = youtube
    ? { ...audienceInteractions.polls, ...youtubePollLimits }
    : audienceInteractions[kind];
  const [title, setTitle] = useState(
    kind === "polls" ? "What should we play next?" : "Will we win this round?",
  );
  const [choices, setChoices] = useState(
    kind === "polls" ? ["One more round", "Something new"] : ["Yes", "No"],
  );
  const [duration, setDuration] = useState<number>(limits.defaultDuration);
  const validationError = youtube
    ? youtubePollError(title, choices)
    : audienceQuestionError(kind, title, choices, duration);
  const valid = !validationError;
  return (
    <div {...stylex.props(styles.form)}>
      <Field label="Question" layout="row" xstyle={automationForm.field}>
        <Input
          value={title}
          maxLength={limits.titleLength}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      {validationError && (
        <Text as="output" size="small" tone="warning">
          {validationError}
        </Text>
      )}
      {choices.map((choice, index) => (
        <Field
          key={index}
          label={`Choice ${index + 1}`}
          layout="row"
          xstyle={automationForm.field}
        >
          <div {...stylex.props(styles.choice)}>
            <Input
              xstyle={styles.choiceInput}
              aria-label={`Choice ${index + 1}`}
              value={choice}
              maxLength={limits.choiceLength}
              onChange={(event) =>
                setChoices(
                  choices.map((value, i) =>
                    i === index ? event.target.value : value,
                  ),
                )
              }
            />
            {choices.length > limits.minChoices && (
              <IconButton
                label={`Remove choice ${index + 1}`}
                onClick={() =>
                  setChoices(choices.filter((_, i) => i !== index))
                }
              >
                <X size={13} />
              </IconButton>
            )}
          </div>
        </Field>
      ))}
      <Button
        size="small"
        variant="quiet"
        disabled={choices.length >= limits.maxChoices}
        onClick={() => setChoices([...choices, ""])}
      >
        <Plus size={13} />
        Add choice
      </Button>
      {!youtube && (
        <NumberField
          xstyle={automationForm.number}
          label="Voting window"
          unit="seconds"
          value={duration}
          min={limits.minDuration}
          max={limits.maxDuration}
          step={15}
          change={setDuration}
        />
      )}
      <div {...stylex.props(styles.actions)}>
        <Button
          size="small"
          variant="primary"
          disabled={!valid}
          onClick={() =>
            void submit(
              youtube
                ? {
                    type: "poll-create",
                    provider: "youtube",
                    title: title.trim(),
                    choices: choices.map((value) => value.trim()),
                  }
                : kind === "polls"
                  ? {
                      type: "poll-create",
                      provider: "twitch",
                      title: title.trim(),
                      choices: choices.map((value) => value.trim()),
                      duration,
                    }
                  : {
                      type: "prediction-create",
                      provider: "twitch",
                      title: title.trim(),
                      outcomes: choices.map((value) => value.trim()),
                      duration,
                    },
            )
          }
        >
          <Play size={13} />
          Start on {youtube ? "YouTube" : "Twitch"}
        </Button>
        <Button size="small" variant="quiet" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
function PredictionRow({
  prediction,
  disabled,
  execute,
}: {
  prediction: AudienceResources["predictions"][number];
  disabled: boolean;
  execute: (op: AutomationPlatformOperation) => Promise<boolean>;
}) {
  const [winner, setWinner] = useState("");
  const mutable =
    prediction.status === "ACTIVE" || prediction.status === "LOCKED";
  return (
    <Section
      title={
        <span {...stylex.props(styles.heading)}>
          <Trophy size={15} />
          {prediction.title}
          <Status value={prediction.status} />
        </span>
      }
      open={mutable}
    >
      <div {...stylex.props(styles.results)}>
        {prediction.outcomes.map((outcome) => (
          <div key={outcome.id} {...stylex.props(styles.result)}>
            <span {...stylex.props(styles.heading)}>
              {outcome.id === prediction.winningOutcomeId && (
                <Check size={14} />
              )}
              {outcome.title}
            </span>
            <Text tone="muted" size="small">
              {outcome.users.toLocaleString()} viewers /{" "}
              {outcome.points.toLocaleString()} points
            </Text>
          </div>
        ))}
      </div>
      {mutable && (
        <div {...stylex.props(styles.actions)}>
          {prediction.status === "ACTIVE" && (
            <Button
              size="small"
              disabled={disabled}
              onClick={() =>
                void execute({
                  type: "prediction-end",
                  provider: "twitch",
                  predictionId: prediction.id,
                  resolution: { status: "locked" },
                })
              }
            >
              <Pause size={13} />
              Lock entries
            </Button>
          )}
          <Select
            aria-label="Winning outcome"
            xstyle={sharingStyles.toolbarSelect}
            value={winner}
            options={[
              { value: "", label: "Choose winner" },
              ...prediction.outcomes.map((outcome) => ({
                value: outcome.id,
                label: outcome.title,
              })),
            ]}
            onValueChange={setWinner}
            disabled={disabled}
          />
          <Button
            size="small"
            variant="primary"
            disabled={disabled || !winner}
            onClick={() =>
              void execute({
                type: "prediction-end",
                provider: "twitch",
                predictionId: prediction.id,
                resolution: { status: "resolved", winningOutcomeId: winner },
              })
            }
          >
            <Trophy size={13} />
            Resolve
          </Button>
          <Button
            size="small"
            variant="danger"
            disabled={disabled}
            onClick={() =>
              void execute({
                type: "prediction-end",
                provider: "twitch",
                predictionId: prediction.id,
                resolution: { status: "canceled" },
              })
            }
          >
            Cancel and refund
          </Button>
        </div>
      )}
    </Section>
  );
}
const styles = stylex.create({
  choice: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
  choiceInput: { flex: 1, minWidth: 0, width: 0 },
  providerPanel: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    ":is([hidden])": { display: "none" },
  },
  root: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
  },
  scroll: { minHeight: 0, overflowY: "auto", flex: 1 },
  toolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    flexWrap: "wrap",
    flexShrink: 0,
  },
  actions: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "wrap",
  },
  heading: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.sm,
    minWidth: 0,
    flexWrap: "wrap",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    maxWidth: 660,
  },
  results: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    marginBottom: space.sm,
  },
  result: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingBlock: space.xs,
    paddingInline: space.sm,
    backgroundColor: colors["--panel"],
  },
});
