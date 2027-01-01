import {
  ObsConnectionSelect,
  useObsTargetSummary,
} from "../obs/ObsConnectionSelect";
import { StatusRegion } from "../../ui/StatusRegion";
import { ProviderTabs } from "../../ui/ProviderTabs";
import { useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  ArrowRight,
  Check,
  Coffee,
  Sparkles,
  Users,
  RefreshCw,
} from "lucide-react";
import { ApiError, type Stream3Client } from "@stream3/client";
import {
  automationStepSummary,
  type AutomationDefinition,
  type AutomationFields,
  type AccountProvider,
} from "@stream3/contracts";
import { Dialog, DialogActions, dialogLayout } from "../../ui/Dialog";
import { Field, Input } from "../../ui/Field";
import { Fieldset } from "../../ui/Fieldset";
import { Button, IconButton } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { SearchPicker } from "../../ui/SearchPicker";
import { colors } from "../../ui/tokens.stylex";
import { AutomationVariables, TemplateInput } from "./TemplateInput";
import { AutomationBadge } from "../appearance";
import { automationForm } from "../form.styles";
import {
  automationRecipes,
  assessAutomationRecipe,
  buildAutomationRecipe,
  recipeDefaults,
  recipeAlertKey,
  recipeAlertCompatible,
  recipeEventCompatible,
  type RecipeCatalog,
  type RecipeKind,
  type RecipeSetup,
  type RecipeReward,
} from "./recipes";

/** Setup only creates a recoverable draft. Save, preview and enable remain explicit workspace actions. */
export function AutomationRecipeDialog({
  client,
  kind,
  catalog: initialCatalog,
  initialRewardId,
  initialProvider,
  onClose,
  onCreate,
}: {
  client: Stream3Client;
  kind: RecipeKind;
  initialRewardId?: string;
  initialProvider?: AccountProvider;
  catalog: RecipeCatalog | null;
  onClose: () => void;
  onCreate: (
    definition: AutomationDefinition,
    sample: AutomationFields,
  ) => void;
}) {
  const [rewardProvider, setRewardProvider] = useState<"twitch" | "kick">(
    initialProvider === "kick" ? "kick" : "twitch",
  );
  const [catalog, setCatalog] = useState(initialCatalog);
  const [setup, setSetup] = useState<RecipeSetup>(() => {
    const defaults = recipeDefaults(
      kind,
      kind === "reward" && initialCatalog
        ? {
            ...initialCatalog,
            events: initialCatalog.events.filter(
              (event) => event.platform === rewardProvider,
            ),
          }
        : initialCatalog,
    );
    return defaults.kind === "reward"
      ? { ...defaults, rewardId: initialRewardId ?? "" }
      : defaults;
  });
  const connectionId = setup.kind === "brb" ? setup.connectionId : undefined;
  const targetSummary = useObsTargetSummary();
  const [rewards, setRewards] = useState<readonly RecipeReward[]>([]);
  const [providers, setProviders] = useState<AccountProvider[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [review, setReview] = useState(false);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], kind) ||
    !Object.is(previousInputs[2], refresh) ||
    !Object.is(previousInputs[3], rewardProvider) ||
    !Object.is(previousInputs[4], connectionId)
  ) {
    setPreviousInputs([client, kind, refresh, rewardProvider, connectionId]);
    setLoading(true);
    setError("");
  }
  useEffect(() => {
    const controller = new AbortController();

    void Promise.allSettled([
      client.request(
        "/api/automations/catalog",
        connectionId ? { connectionId } : {},
        { signal: controller.signal },
      ),
      kind === "reward"
        ? client.request(
            "/api/accounts/audience",
            { provider: rewardProvider, section: "rewards" },
            { signal: controller.signal },
          )
        : Promise.resolve(null),
      client.request("/api/live/state", {}, { signal: controller.signal }),
    ])
      .then(([catalogResult, audienceResult, liveResult]) => {
        if (controller.signal.aborted) return;
        const next =
          catalogResult.status === "fulfilled" ? catalogResult.value : null;
        const audience =
          audienceResult.status === "fulfilled" &&
          audienceResult.value?.section === "rewards"
            ? audienceResult.value
            : null;
        const live =
          liveResult.status === "fulfilled" ? liveResult.value : null;
        if (next) setCatalog(next);
        if (audienceResult.status === "fulfilled")
          setRewards(audience?.data ?? []);
        const connected = (live?.accounts ?? [])
          .filter((account) => account.status === "connected")
          .map((account) => account.provider);
        if (live) setProviders(connected);
        if (kind === "reward" && !connected.includes(rewardProvider)) {
          const available = connected.find(
            (provider) => provider === "twitch" || provider === "kick",
          );
          if (available) setRewardProvider(available);
        }
        setSetup((current) => {
          const provider = connected.includes(current.provider)
            ? current.provider
            : (connected[0] ?? current.provider);
          switch (current.kind) {
            case "roll":
              return { ...current, provider };
            case "brb": {
              const defaults = recipeDefaults("brb", next);
              return {
                ...current,
                provider,
                scene: current.scene || defaults.scene,
                microphone: current.microphone || defaults.microphone,
              };
            }
            case "raid": {
              const defaults = recipeDefaults("raid", next);
              return {
                ...current,
                provider,
                eventKey: current.eventKey || defaults.eventKey,
                alertKey: current.alertKey || defaults.alertKey,
              };
            }
            case "reward": {
              const defaults = recipeDefaults(
                "reward",
                next && {
                  ...next,
                  events: next.events.filter(
                    (event) => event.platform === rewardProvider,
                  ),
                },
              );
              const enabled =
                audience?.data.filter((reward) => reward.enabled) ?? [];
              return {
                ...current,
                provider,
                eventKey: current.eventKey || defaults.eventKey,
                alertKey: current.alertKey || defaults.alertKey,
                rewardId:
                  current.rewardId ||
                  (enabled.length === 1 ? enabled[0].id : ""),
              };
            }
          }
        });
        const failures = [catalogResult, audienceResult, liveResult].flatMap(
          (result) => {
            if (result.status === "fulfilled") return [];
            const cause: unknown = result.reason;
            return [
              cause instanceof ApiError && cause.status === 403
                ? `${cause.message} Check this account’s access in Integrations, then refresh resources.`
                : cause instanceof Error
                  ? cause.message
                  : "Could not load resources",
            ];
          },
        );
        setError([...new Set(failures)].join(" "));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, kind, refresh, rewardProvider, connectionId]);
  const assessment = useMemo(
    () => assessAutomationRecipe(setup, catalog, rewards, providers),
    [setup, catalog, rewards, providers],
  );
  const result = assessment.type === "ready" ? assessment.value : undefined;
  const events = (catalog?.events ?? [])
    .filter(
      (event) =>
        recipeEventCompatible(kind, event) &&
        (kind !== "reward" || event.platform === rewardProvider),
    )
    .map((event) => ({ key: event.key, label: event.label }));
  const alerts = (catalog?.alerts ?? [])
    .filter((alert) =>
      recipeAlertCompatible(
        kind,
        alert,
        catalog?.events.find(
          (event) => event.key === ("eventKey" in setup ? setup.eventKey : ""),
        ),
      ),
    )
    .map((alert) => ({
      key: recipeAlertKey(alert),
      label: alert.layerName,
      detail: alert.overlayName,
    }));
  const rewardChoices = rewards
    .filter((reward) => reward.enabled)
    .map((reward) => ({ key: reward.id, label: reward.title }));
  const sceneChoices = (catalog?.obs.scenes ?? []).map((name) => ({
    key: name,
    label: name,
  }));
  const inputChoices = (catalog?.obs.inputs ?? []).map((name) => ({
    key: name,
    label: name,
  }));
  const Icon =
    kind === "reward"
      ? Sparkles
      : kind === "raid" || kind === "roll"
        ? Users
        : Coffee;
  return (
    <Dialog
      title={automationRecipes.find((recipe) => recipe.id === kind)!.name}
      onClose={onClose}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(styles.heading)}>
        <Icon size={16} />
        <Text size="small" tone="muted">
          {review ? "Review action" : "Configure recipe"}
        </Text>
        <IconButton
          variant="quiet"
          label="Refresh resources"
          disabled={loading}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <RefreshCw size={14} />
        </IconButton>
      </div>
      <div {...stylex.props(styles.body)}>
        {review && result ? (
          <>
            {assessment.type === "ready" &&
              assessment.summary.map((row) => (
                <div key={row.label} {...stylex.props(styles.reviewRow)}>
                  <Text size="small" tone="muted">
                    {row.label}
                  </Text>
                  <Text size="small">
                    {row.label === "Production"
                      ? targetSummary(connectionId, row.value)
                      : row.value}
                  </Text>
                </div>
              ))}
            <div {...stylex.props(styles.heading)}>
              <AutomationBadge
                kind={{
                  entity: "trigger",
                  type: kind === "brb" || kind === "roll" ? "chat" : "event",
                }}
              />
              <Text size="small">
                {setup.kind === "reward"
                  ? rewards.find((reward) => reward.id === setup.rewardId)
                      ?.title
                  : kind === "raid"
                    ? "Incoming raid"
                    : setup.kind === "roll"
                      ? setup.command
                      : "!brb / !break"}
              </Text>
            </div>
            <ol {...stylex.props(styles.steps)}>
              {result.definition.steps.map((step, index) => (
                <li key={index}>
                  <div {...stylex.props(styles.heading)}>
                    <AutomationBadge
                      kind={{ entity: "step", type: step.type }}
                    />
                    <Text size="small">
                      {step.type === "alert"
                        ? catalog?.alerts.find(
                            (alert) =>
                              alert.overlayId === step.overlayId &&
                              alert.layerId === step.layerId,
                          )?.layerName
                        : automationStepSummary(step)}
                    </Text>
                  </div>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <Fieldset compact disabled={loading}>
            <Field label="Name" layout="row" xstyle={automationForm.field}>
              <Input
                value={setup.name}
                maxLength={100}
                onChange={(event) =>
                  setSetup({ ...setup, name: event.target.value })
                }
              />
            </Field>
            {setup.kind === "roll" && (
              <>
                <Field
                  layout="row"
                  label="Chat account"
                  xstyle={automationForm.field}
                >
                  <ProviderTabs
                    label="Roll command account"
                    value={setup.provider}
                    providers={providers}
                    onValueChange={(provider) => {
                      setSetup({ ...setup, provider });
                    }}
                  />
                </Field>
                <Field
                  layout="row"
                  label="Command"
                  xstyle={automationForm.field}
                >
                  <Input
                    value={setup.command}
                    onChange={(event) =>
                      setSetup({ ...setup, command: event.target.value })
                    }
                  />
                </Field>
                {(["minimum", "maximum"] as const).map((key) => (
                  <Field
                    key={key}
                    layout="row"
                    xstyle={automationForm.field}
                    label={key === "minimum" ? "Minimum" : "Maximum"}
                  >
                    <Input
                      type="number"
                      value={setup[key]}
                      onChange={(event) =>
                        setSetup({ ...setup, [key]: event.target.value })
                      }
                    />
                  </Field>
                ))}
              </>
            )}
            {"eventKey" in setup && (
              <>
                <Field
                  label="Event source"
                  layout="row"
                  xstyle={automationForm.field}
                >
                  <SearchPicker
                    label="Event source"
                    searchLabel="Search event sources"
                    options={events}
                    value={events.find((event) => event.key === setup.eventKey)}
                    fallback="Choose a connected source"
                    onSelect={(event) =>
                      setSetup({ ...setup, eventKey: event.key })
                    }
                  />
                </Field>
                {setup.kind === "reward" && (
                  <ProviderTabs
                    value={rewardProvider}
                    providers={providers.filter(
                      (provider) =>
                        provider === "twitch" || provider === "kick",
                    )}
                    onValueChange={(provider) => {
                      setRewardProvider(provider);
                      setSetup({
                        ...setup,
                        rewardId: "",
                        eventKey: "",
                        alertKey: "",
                      });
                    }}
                    label="Reward provider"
                  />
                )}
                {setup.kind === "reward" && (
                  <Field
                    label="Reward"
                    layout="row"
                    xstyle={automationForm.field}
                  >
                    <SearchPicker
                      label="Channel reward"
                      searchLabel="Search channel rewards"
                      options={rewardChoices}
                      value={rewardChoices.find(
                        (reward) => reward.key === setup.rewardId,
                      )}
                      fallback="Choose an enabled reward"
                      onSelect={(reward) =>
                        setSetup({ ...setup, rewardId: reward.key })
                      }
                    />
                  </Field>
                )}
                <Field
                  label="Overlay effect"
                  layout="row"
                  xstyle={automationForm.field}
                >
                  <SearchPicker
                    label="Overlay effect"
                    searchLabel="Search published alerts"
                    options={alerts}
                    value={alerts.find((alert) => alert.key === setup.alertKey)}
                    fallback="Choose a published alert"
                    onSelect={(alert) =>
                      setSetup({ ...setup, alertKey: alert.key })
                    }
                  />
                </Field>
              </>
            )}
            {setup.kind === "brb" && (
              <>
                <ObsConnectionSelect
                  value={setup.connectionId}
                  onChange={(id) => {
                    // Never carry discovery or defaults across production hosts.
                    setCatalog(null);
                    setSetup({
                      ...setup,
                      connectionId: id,
                      scene: "",
                      microphone: "",
                    });
                  }}
                />
                <Field
                  label="BRB scene"
                  layout="row"
                  xstyle={automationForm.field}
                >
                  <SearchPicker
                    label="BRB scene"
                    searchLabel="Search scenes"
                    options={sceneChoices}
                    value={sceneChoices.find(
                      (scene) => scene.key === setup.scene,
                    )}
                    fallback="Choose a scene"
                    onSelect={(scene) =>
                      setSetup({ ...setup, scene: scene.key })
                    }
                  />
                </Field>
                <Field
                  label="Mute input"
                  layout="row"
                  xstyle={automationForm.field}
                >
                  <SearchPicker
                    label="Mute input"
                    searchLabel="Search inputs"
                    options={inputChoices}
                    value={inputChoices.find(
                      (input) => input.key === setup.microphone,
                    )}
                    fallback="Choose an input"
                    onSelect={(input) =>
                      setSetup({ ...setup, microphone: input.key })
                    }
                  />
                </Field>
                <Text size="small" tone="muted">
                  !brb / !break — Moderators
                </Text>
              </>
            )}

            <Field
              label={kind === "roll" ? "Reply" : "Message (optional)"}
              layout="row"
              xstyle={automationForm.field}
            >
              <AutomationVariables.Provider
                value={
                  kind === "roll"
                    ? ["name", "result.roll.after"]
                    : kind === "raid"
                      ? ["name", "quantity"]
                      : ["name", "message", "rewardId"]
                }
              >
                <TemplateInput
                  label="Chat message (optional)"
                  value={setup.message}
                  onChange={(message) => setSetup({ ...setup, message })}
                  multiline
                />
              </AutomationVariables.Provider>
            </Field>
          </Fieldset>
        )}
        {error && (
          <Text size="small" tone="danger" role="alert">
            {error}
          </Text>
        )}
        {!loading && !error && assessment.type === "blocked" && (
          <StatusRegion xstyle={styles.requirements}>
            {assessment.issues.map((issue) => (
              <div key={issue.target}>
                <Text size="small">{issue.message}</Text>
                <Text size="small" tone="muted">
                  {issue.next}
                </Text>
              </div>
            ))}
          </StatusRegion>
        )}
        {loading && (
          <Text as="output" size="small" tone="muted">
            Loading resources…
          </Text>
        )}
      </div>
      <DialogActions>
        <Button
          size="small"
          variant="quiet"
          onClick={() => (review ? setReview(false) : onClose())}
        >
          {review ? "Back" : "Cancel"}
        </Button>
        <Button
          size="small"
          variant="primary"
          disabled={!result || loading || !!error}
          onClick={() => {
            if (!result || !catalog) return;
            if (!review) {
              setReview(true);
              return;
            }
            const created = buildAutomationRecipe(
              setup,
              catalog,
              rewards,
              crypto.randomUUID(),
            );
            onCreate(created.definition, created.sample);
          }}
        >
          {review ? (
            <>
              <Check size={14} /> Create draft
            </>
          ) : (
            <>
              Review <ArrowRight size={14} />
            </>
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
const styles = stylex.create({
  requirements: { display: "flex", flexDirection: "column", gap: 8 },
  reviewRow: {
    display: "grid",
    gridTemplateColumns: "84px minmax(0,1fr)",
    gap: 8,
  },
  heading: {
    display: "flex",
    gap: 8,
    alignItems: "center",
    color: colors["--muted"],
    marginBottom: 12,
  },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    overflowY: "auto",
    paddingBlock: 2,
    paddingInline: 2,
    minHeight: 0,
  },
  steps: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    paddingInlineStart: 24,
    marginBlock: 4,
    fontSize: 13,
  },
});
