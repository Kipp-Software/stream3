import { connectorCatalog, connectorProvider } from "./automation-connectors";
import { isAutomationBlockType } from "./automation-structure";
import {
  elgatoOperationChoices,
  newElgatoOperation,
} from "./automation-elgato";
import {
  pointsOperationLabels,
  newPointsOperation,
  type AutomationPointsKind,
} from "./automation-points";
import {
  coreControlLabels,
  newCoreControlOperation,
  type CoreControlOperation,
} from "./automation-core-controls";
import {
  coreDesktopOperationChoices,
  newCoreDesktopOperation,
} from "./automation-core-desktop";
import { platformOperationProviders } from "./automation-platform";
import { isUserGroupOperation } from "./user-groups";
import { changePlatformOperationProvider } from "../integrations/platform-operation-strategies";
import {
  newAutomationObsRead,
  AutomationObsReadSchemas,
} from "./automation-obs-read";
import { newAutomationObsRequest } from "./automation-obs-request";
import { newCustomObsRequest } from "../obs/obs-custom-request";
import { obsMediaActions } from "../obs/obs-production";
import { type AutomationStep } from "./automation";
import { automationStepDefaults as steps } from "./automation-action-catalog";
import { calculationActionCatalog as calculations } from "./automation-calculation-catalog";
import { platformActionCatalog as platformOperations } from "./automation-platform-catalog";
import {
  automationRoots,
  compareAutomationPlacement,
  type AutomationPlacement,
} from "./automation-placement";

export type StepChoice = {
  key: string;
  label: string;
  placement: AutomationPlacement;
  searchText: string;
  create: () => AutomationStep;
};
const actionSourceSearch: Record<string, string> = {
  "twitch.sub-counter-get": "Get Twitch Sub Counter Count A444 local rollover",
  "twitch.sub-counter-set": "Set Twitch Sub Counter Count A445 local rollover",
  "twitch.latest-subscriber-get":
    "Get Latest Subscriber A446 observed new gifted recipient plan",
  "twitch.user-info-get":
    "Add Target Info A459 public profile latest prior activity history",
  "twitch.present-user-get": "Add Present User A456",
  "twitch.random-users-get": "Add Random Users A457",
  "twitch.guest-star-session-create": "Create Guest Star Session A386",
  "twitch.guest-star-invite-delete": "Delete Guest Star Invite A387",
  "twitch.guest-star-slot-delete": "Delete Guest Star Slot A388",
  "twitch.guest-star-session-end": "End Guest Star Session A389",
  "twitch.guest-star-invite-send": "Send Guest Star Invite A393",
  "twitch.guest-star-settings-update":
    "Update Channel Guest Star Settings A394",
  "twitch.guest-star-slot-update": "Update Guest Star Slot A395",
  "twitch.guest-star-slot-settings-update":
    "Update Guest Star Slot Settings A396",

  "twitch.guest-star-slot-assign": "Assign Guest Star Slot A385",
  "twitch.guest-star-settings-get": "Get Channel Guest Star Settings A390",
  "twitch.guest-star-invites-get": "Get Guest Star Invites A391",
  "twitch.guest-star-session-get": "Get Guest Star Session A392",
};
const choice = (
  key: string,
  placement: AutomationPlacement,
  label: string,
  create: () => AutomationStep,
): StepChoice => ({
  key,
  label,
  placement,
  searchText: actionSourceSearch[key]
    ? `${automationRoots[placement.root].label} ${actionSourceSearch[key]}`
    : key === "kick.random-users-get"
      ? `${automationRoots[placement.root].label} Add Random Users A268`
      : key === "kick.broadcaster-info-get"
        ? `${automationRoots[placement.root].label} Add Broadcaster Information A267`
        : key === "kick.user-info-get"
          ? `${automationRoots[placement.root].label} Get User Info for Target Info A269`
          : key === "kick.user-group-add"
            ? `${automationRoots[placement.root].label} Add User To Group A264`
            : key === "kick.user-group-remove"
              ? `${automationRoots[placement.root].label} Remove User From Group A265`
              : key === "kick.user-group-contains"
                ? `${automationRoots[placement.root].label} User In Group A266`
                : key === "kick.reward-group-enabled"
                  ? `${automationRoots[placement.root].label} Set Group Enabled State A259`
                  : key === "kick.reward-group-paused"
                    ? `${automationRoots[placement.root].label} Set Group Paused State A260`
                    : key === "kick.reward-update"
                      ? `${automationRoots[placement.root].label} Update Reward A263`
                      : key === "kick.reward-configure"
                        ? `${automationRoots[placement.root].label} Configure Rewards A251`
                        : key === "kick.reward-get-info"
                          ? `${automationRoots[placement.root].label} Get Reward Info A252`
                          : key === "twitch.chat-pin-get"
                            ? `${automationRoots[placement.root].label} Get Pinned Chat Message A373`
                            : key === "twitch.chat-pin"
                              ? `${automationRoots[placement.root].label} Pin Chat Message A374`
                              : key === "twitch.chat"
                                ? `${automationRoots[placement.root].label} Send Message A377`
                                : key === "twitch.chat-announcement"
                                  ? `${automationRoots[placement.root].label} Send Announcement A376`
                                  : key === "twitch.reply"
                                    ? `${automationRoots[placement.root].label} Reply To Message A375`
                                    : key === "twitch.chat-pin-remove"
                                      ? `${automationRoots[placement.root].label} Unpin Chat Message A378`
                                      : key === "twitch.chat-pin-update"
                                        ? `${automationRoots[placement.root].label} Update Updated Pinned Chat Message Duration A379 A380`
                                        : key === "twitch.user-group-add"
                                          ? `${automationRoots[placement.root].label} Add User To Group A452`
                                          : key === "twitch.user-group-remove"
                                            ? `${automationRoots[placement.root].label} Remove User From Group A453`
                                            : key ===
                                                "twitch.user-group-contains"
                                              ? `${automationRoots[placement.root].label} User in Group A454`
                                              : key === "twitch.team-info-get"
                                                ? `${automationRoots[placement.root].label} Get Team Info A458`
                                                : key === "twitch.chat-clear"
                                                  ? `${automationRoots[placement.root].label} Clear Chat Messages A372`
                                                  : key === "twitch.tag-set"
                                                    ? `${automationRoots[placement.root].label} Set Channel Tags A451`
                                                    : key === "twitch.tag-clear"
                                                      ? `${automationRoots[placement.root].label} Clear Channel Tags A449`
                                                      : key === "twitch.tag-add"
                                                        ? `${automationRoots[placement.root].label} Add Channel Tag A448`
                                                        : key ===
                                                            "twitch.tag-remove"
                                                          ? `${automationRoots[placement.root].label} Remove Channel Tag A450`
                                                          : key ===
                                                              "twitch.stream-marker-create"
                                                            ? `${automationRoots[placement.root].label} Create Stream Marker A367`
                                                            : key ===
                                                                "twitch.follow-age-get"
                                                              ? `${automationRoots[placement.root].label} Get Follow Age Info for Target A382`
                                                              : key ===
                                                                  "twitch.latest-follower-get"
                                                                ? `${automationRoots[placement.root].label} Get Latest Follower A384`
                                                                : key ===
                                                                    "twitch.follower-count-get"
                                                                  ? `${automationRoots[placement.root].label} Get Follower Count A383`
                                                                  : key ===
                                                                      "twitch.viewer-count-get"
                                                                    ? `${automationRoots[placement.root].label} Add Viewer Count A365`
                                                                    : key ===
                                                                        "twitch.charity-get-active"
                                                                      ? `${automationRoots[placement.root].label} Get Latest Charity Campaign A371`
                                                                      : automationRoots[
                                                                          placement
                                                                            .root
                                                                        ].label,
  create,
});
const obs = (
  key: string,
  label: string,
  group: Extract<AutomationPlacement, { root: "obs" }>["group"],
  operation: Extract<AutomationStep, { type: "obs" }>["operation"],
) =>
  choice(`obs.${key}`, { root: "obs", group }, label, () => ({
    type: "obs",
    operation: { ...operation },
  }));
const platformChoices = Object.values(platformOperations).flatMap(
  ({ label, create, group }) => {
    const operation = create();
    return platformOperationProviders[operation.type].map((provider) =>
      choice(
        `${provider}.${operation.type}`,
        { root: provider, group },
        label,
        () => ({
          type: "platform",
          operation: (() => {
            const result = changePlatformOperationProvider(create(), provider);
            if (result.status === "unsupported")
              throw new Error(`Unsupported catalog provider: ${provider}`);
            return result.operation;
          })(),
        }),
      ),
    );
  },
);
const instructionPlacement = {
  if: { root: "flow", group: "conditions" },
  switch: { root: "flow", group: "conditions" },
  random: { root: "flow", group: "conditions" },
  condition: { root: "flow", group: "conditions" },
  repeat: { root: "flow", group: "loops" },
  foreach: { root: "flow", group: "loops" },
  while: { root: "flow", group: "loops" },
  break: { root: "flow", group: "loops" },
  continue: { root: "flow", group: "loops" },
  try: { root: "flow", group: "execution" },
  stop: { root: "flow", group: "execution" },
  delay: { root: "flow", group: "execution" },
  script: { root: "system", group: "logs" },
  log: { root: "system", group: "logs" },
  call: { root: "automations", group: "run" },
  enqueue: { root: "automations", group: "run" },
  alert: { root: "stream", group: "alerts" },
} satisfies Record<string, AutomationPlacement>;
const choices: StepChoice[] = [
  ...Object.entries(connectorCatalog).map(([type, entry]) =>
    choice(
      "core." + type,
      {
        root: connectorProvider(type),
        group: "controls",
      },
      entry.label,
      () => ({ type: "core", operation: entry.create(), output: "result" }),
    ),
  ),
  choice(
    "core.app-file-processes",
    { root: "system", group: "files" },
    "List running applications in an approved folder",
    () => ({
      type: "core",
      operation: {
        type: "app-file-processes",
        appId: "example.app",
        directory: "games",
      },
      output: "games",
    }),
  ),
  choice(
    "core.app-file-list",
    { root: "system", group: "files" },
    "List files in a connected folder",
    () => ({
      type: "core",
      operation: {
        type: "app-file-list",
        appId: "example.app",
        directory: "exports",
        cursor: "",
      },
      output: "files",
    }),
  ),
  choice(
    "core.app-file-read",
    { root: "system", group: "files" },
    "Read text in a connected folder",
    () => ({
      type: "core",
      operation: {
        type: "app-file-read",
        appId: "example.app",
        directory: "exports",
        name: "report.csv",
      },
      output: "file",
    }),
  ),
  choice(
    "core.app-file-write",
    { root: "system", group: "files" },
    "Write text in a connected folder",
    () => ({
      type: "core",
      operation: {
        type: "app-file-write",
        appId: "example.app",
        directory: "exports",
        name: "report.csv",
        text: "",
        overwrite: false,
      },
      output: "file",
    }),
  ),
  choice(
    "core.app-sound-play",
    { root: "system", group: "files" },
    "Play a named sound or approved download",
    () => ({
      type: "core",
      operation: {
        type: "app-sound-play",
        appId: "example.app",
        sound: "effects",
        name: "gong",
        volume: 1,
        wait: false,
        replace: false,
      },
      output: "playback",
    }),
  ),
  choice(
    "core.app-image-open",
    { root: "system", group: "files" },
    "Prepare a local image or production capture",
    () => ({
      type: "core",
      operation: {
        type: "app-image-open",
        appId: "example.app",
        media: "photos",
        name: "",
        style: "original",
      },
      output: "image",
    }),
  ),
  choice(
    "core.app-image-discord",
    { root: "system", group: "files" },
    "Send an approved image to Discord",
    () => ({
      type: "core",
      operation: {
        type: "app-image-discord",
        appId: "example.app",
        media: "photos",
        handle: "{{image.handle}}",
        content: "Snapshot",
      },
      output: "message",
    }),
  ),
  choice(
    "core.app-image-resize",
    { root: "system", group: "files" },
    "Resize an image in a connected folder",
    () => ({
      type: "core",
      operation: {
        type: "app-image-resize",
        appId: "example.app",
        directory: "photos",
        name: "capture.png",
        output: "compact.jpg",
        width: 1280,
        quality: 82,
        limitKiB: 0,
        overwrite: false,
      },
      output: "image",
    }),
  ),
  choice(
    "core.community-request",
    { root: "data", group: "variables" },
    "Send declared community request",
    () => ({
      type: "core",
      operation: {
        type: "community-request",
        appId: "example.app",
        requestId: "lookup",
        parameters: {},
      },
      output: "request",
    }),
  ),
  choice(
    "core.emote-catalog",
    { root: "data", group: "variables" },
    "Read channel emotes",
    () => ({
      type: "core",
      operation: {
        type: "emote-catalog",
        platform: "twitch",
        accountId: "account",
        catalog: "7tv",
      },
      output: "emotes",
    }),
  ),
  choice(
    "core.audience-stats",
    { root: "data", group: "variables" },
    "Read viewer statistics",
    () => ({
      type: "core",
      operation: {
        type: "audience-stats",
        platform: "twitch",
        accountId: "account",
        userId: "viewer",
      },
      output: "result",
    }),
  ),
  choice(
    "core.audience-history",
    { root: "data", group: "variables" },
    "Read viewer stream history",
    () => ({
      type: "core",
      operation: {
        type: "audience-history",
        platform: "twitch",
        accountId: "account",
        userId: "viewer",
      },
      output: "result",
    }),
  ),
  choice(
    "core.currency-get",
    { root: "data", group: "variables" },
    "Read plugin balance",
    () => ({
      type: "core",
      operation: {
        type: "currency-get",
        platform: "twitch",
        accountId: "account",
        userId: "viewer",
        appId: "example.app",
        currency: "loyalty",
      },
      output: "result",
    }),
  ),
  choice(
    "core.currency-spend",
    { root: "data", group: "variables" },
    "Spend plugin currency",
    () => ({
      type: "core",
      operation: {
        type: "currency-spend",
        platform: "twitch",
        accountId: "account",
        userId: "viewer",
        appId: "example.app",
        currency: "loyalty",
        amount: 1,
        transactionId: "{{event.message_id}}",
      },
      output: "result",
    }),
  ),
  choice(
    "core.broadcast-snapshot",
    { root: "data", group: "variables" },
    "Read broadcast state",
    () => ({
      type: "core",
      operation: {
        type: "broadcast-snapshot",
        platform: "twitch",
        accountId: "account",
      },
      output: "broadcast",
    }),
  ),
  choice(
    "core.chat-retained",
    { root: "data", group: "variables" },
    "Check retained chat messages",
    () => ({
      type: "core",
      operation: { type: "chat-retained", ids: ["twitch:channel:message"] },
      output: "visibility",
    }),
  ),
  choice(
    "core.delete-message",
    { root: "data", group: "variables" },
    "Delete one selected or triggering chat message",
    () => ({
      type: "core",
      operation: {
        type: "delete-message",
        platform: "twitch",
        accountId: "account",
        channelId: "channel",
      },
      output: "moderation",
    }),
  ),
  choice(
    "core.viewer-query",
    { root: "data", group: "variables" },
    "Query viewer values",
    () => ({
      type: "core",
      operation: {
        type: "viewer-query",
        population: "observed",
        platform: "twitch",
        accountId: "account",
        key: "points",
        cursor: "",
        limit: 10,
        order: "top",
      },
      output: "viewers",
    }),
  ),
  choice(
    "core.viewer-delete",
    { root: "data", group: "variables" },
    "Delete a reviewed viewer value",
    () => ({
      type: "core",
      operation: {
        type: "viewer-delete",
        population: "observed",
        platform: "twitch",
        accountId: "account",
        key: "points",
        rows: [{ userId: "{{userId}}", revision: "{{revision}}" }],
        preview: "{{preview}}",
      },
      output: "removed",
    }),
  ),
  choice(
    "core.collection-query",
    { root: "data", group: "variables" },
    "Query and rank a collection",
    () => ({
      type: "core",
      operation: {
        type: "collection-query",
        collection: "example",
        index: "$key",
        order: "asc",
        cursor: "",
        limit: 10,
      },
      output: "rows",
    }),
  ),
  choice(
    "core.collection-batch",
    { root: "data", group: "variables" },
    "Run a collection batch",
    () => ({
      type: "core",
      operation: {
        type: "collection-batch",
        collection: "example",
        mode: "export",
        command: "start",
        jobId: "backup",
        expectedRevision: 0,
      },
      output: "progress",
    }),
  ),
  choice(
    "core.collection-transaction",
    { root: "data", group: "variables" },
    "Reserve points with a record and job",
    () => ({
      type: "core",
      operation: {
        type: "collection-transaction",
        appId: "example.app",
        collection: "example",
        definition: "Points",
        namespace: "example.jobs",
        changes: [
          { type: "set", key: "entry", expectedRevision: 0, value: null },
        ],
        reservation: {
          platform: "twitch",
          userId: "{{userId}}",
          amount: "1",
          transactionId: "entry",
        },
        job: {
          key: "dispatch",
          event: "entry",
          dueAt: 0,
          expectedRevision: 0,
          fields: {},
        },
      },
      output: "receipt",
    }),
  ),
  choice(
    "core.view-query",
    { root: "data", group: "variables" },
    "Read published app view",
    () => ({
      type: "core",
      operation: {
        type: "view-query",
        appId: "example.app",
        slot: "records",
        order: "desc",
        cursor: "",
        limit: 10,
      },
      output: "rows",
    }),
  ),
  choice(
    "core.audience-query",
    { root: "data", group: "variables" },
    "Query observed audience",
    () => ({
      type: "core",
      operation: {
        type: "audience-query",
        platform: "twitch",
        accountId: "account",
        source: "observed",
        since: 0,
        cursor: "",
        limit: 10,
      },
      output: "audience",
    }),
  ),
  choice(
    "core.viewer-batch",
    { root: "data", group: "variables" },
    "Update viewer values in batches",
    () => ({
      type: "core",
      operation: {
        type: "viewer-batch",
        mode: "clear",
        collection: "example",
        platform: "twitch",
        accountId: "account",
        population: "observed",
        key: "points",
        command: "start",
        jobId: "cleanup",
        expectedRevision: 0,
      },
      output: "progress",
    }),
  ),
  choice(
    "core.collection-get",
    { root: "data", group: "variables" },
    "Read collection entry",
    () => ({
      type: "core",
      operation: {
        type: "collection-get",
        collection: "example",
        key: "entry",
      },
      output: "collection",
    }),
  ),
  choice(
    "core.app-whisper-session",
    { root: "data", group: "variables" },
    "Manage a private Twitch lobby",
    () => ({
      type: "core",
      operation: {
        type: "app-whisper-session",
        appId: "example.app",
        state: "status",
      },
      output: "lobby",
    }),
  ),
  choice(
    "core.app-whisper-code",
    { root: "data", group: "variables" },
    "Whisper lobby code to !join viewer",
    () => ({
      type: "core",
      operation: { type: "app-whisper-code", appId: "example.app" },
      output: "seat",
    }),
  ),
  choice(
    "core.community-action",
    { root: "data", group: "variables" },
    "Queue a selected app action",
    () => ({
      type: "core",
      operation: {
        type: "community-action",
        appId: "example.app",
        slot: "greeting",
        parameters: {},
      },
      output: "queued",
    }),
  ),
  choice(
    "core.community-timer",
    { root: "data", group: "variables" },
    "Update a selected app timer",
    () => ({
      type: "core",
      operation: {
        type: "community-timer",
        appId: "example.app",
        slot: "schedule",
        state: "enabled",
      },
      output: "timer",
    }),
  ),
  choice(
    "core.community-settings",
    { root: "data", group: "variables" },
    "Read community app settings",
    () => ({
      type: "core",
      operation: { type: "community-settings", appId: "example.app" },
      output: "settings",
    }),
  ),
  choice(
    "core.collection-list",
    { root: "data", group: "variables" },
    "List collection entries",
    () => ({
      type: "core",
      operation: {
        type: "collection-list",
        collection: "example",
        cursor: "",
        limit: 20,
      },
      output: "collection",
    }),
  ),
  choice(
    "core.collection-mutate",
    { root: "data", group: "variables" },
    "Update collection atomically",
    () => ({
      type: "core",
      operation: {
        type: "collection-mutate",
        collection: "example",
        changes: [
          { type: "set", key: "entry", expectedRevision: 0, value: null },
        ],
      },
      output: "collection",
    }),
  ),
  choice(
    "core.job-schedule",
    { root: "data", group: "variables" },
    "Schedule durable event",
    () => ({
      type: "core",
      operation: {
        type: "job-schedule",
        namespace: "example",
        key: "deadline",
        expectedRevision: 0,
        dueAt: 0,
        intervalMs: 0,
        event: "deadline",
        fields: {},
      },
      output: "job",
    }),
  ),
  choice(
    "core.job-cancel",
    { root: "data", group: "variables" },
    "Cancel durable event",
    () => ({
      type: "core",
      operation: {
        type: "job-cancel",
        namespace: "example",
        key: "deadline",
        expectedRevision: 0,
      },
      output: "job",
    }),
  ),
  choice(
    "core.job-list",
    { root: "data", group: "variables" },
    "List durable events",
    () => ({
      type: "core",
      operation: {
        type: "job-list",
        namespace: "example",
        cursor: "",
        limit: 20,
      },
      output: "jobs",
    }),
  ),
  choice(
    "core.user-in-group",
    { root: "data", group: "variables" },
    "Check local group membership",
    () => ({
      type: "core",
      operation: {
        type: "user-in-group",
        platform: "twitch",
        groupName: "",
        userId: "",
      },
      output: "membership",
    }),
  ),
  choice(
    "core.user-group-members",
    { root: "data", group: "variables" },
    "List local group members",
    () => ({
      type: "core",
      operation: { type: "user-group-members", groupName: "" },
      output: "group",
    }),
  ),
  choice(
    "core.clear-temporary",
    { root: "data", group: "variables" },
    "Clear temporary variables",
    steps.core,
  ),
  choice(
    "core.emit-event",
    { root: "automations", group: "signals" },
    "Emit custom local event",
    () => ({
      type: "core",
      operation: { type: "emit-event", name: "", fields: {} },
      output: "event",
    }),
  ),
  ...Object.entries(pointsOperationLabels).map(([id, label]) =>
    choice(`points.${id}`, { root: "stream", group: "points" }, label, () => ({
      type: "points",
      operation: newPointsOperation(id as AutomationPointsKind),
      output: "points",
    })),
  ),
  ...Object.entries(coreControlLabels).map(([id, label]) =>
    choice(
      `core-control.${id}`,
      { root: "automations", group: "controls" },
      label,
      () => ({
        type: "core-control",
        operation: newCoreControlOperation(id as CoreControlOperation["type"]),
        output: "control",
      }),
    ),
  ),
  ...elgatoOperationChoices.map(({ value, label, placement }) =>
    choice(`elgato.${value}`, placement, label, () => ({
      type: "elgato",
      operation: newElgatoOperation(value),
      output: "elgato",
    })),
  ),
  ...coreDesktopOperationChoices.map(({ value, label, placement }) =>
    choice(`core-desktop.${value}`, placement, label, () => ({
      type: "core-desktop",
      operation: newCoreDesktopOperation(value),
      output: "desktop",
    })),
  ),
  ...(["twitch", "youtube", "kick"] as const).map((provider) =>
    choice(
      `${provider}.first-words-reset`,
      { root: provider, group: "chat" },
      `Reset ${provider} First Words`,
      () => ({ type: "first-words-reset", provider, policy: "until-reset" }),
    ),
  ),
  choice(
    "obs.request",
    { root: "obs", group: "requests" },
    "Production request",
    () => ({
      type: "obs-request",
      request: newAutomationObsRequest("GetStudioModeEnabled"),
      output: "obs",
    }),
  ),
  choice(
    "obs.raw-request",
    { root: "obs", group: "requests" },
    "Custom production request",
    () => ({
      type: "obs-request",
      request: newCustomObsRequest(),
      output: "obs",
    }),
  ),
  ...(["twitch", "youtube", "kick"] as const).map((provider) =>
    choice(
      `${provider}.chat`,
      { root: provider, group: "chat" },
      "Send chat message",
      () => ({ type: "chat", provider, text: "" }),
    ),
  ),
  choice(
    "twitch.reply",
    { root: "twitch", group: "chat" },
    "Reply to message",
    () => ({
      type: "chat",
      provider: "twitch",
      text: "",
      replyToMessageId: "{{message_id}}",
    }),
  ),
  choice(
    "kick.reply",
    { root: "kick", group: "chat" },
    "Reply to message",
    () => ({
      type: "chat",
      provider: "kick",
      text: "",
      replyToMessageId: "{{message_id}}",
      replyToChannelId: "{{channel_id}}",
    }),
  ),
  ...platformChoices.filter(
    (item) =>
      ![
        "moderate",
        "role-update",
        "suspicious-status",
        "chat-mode",
        "poll-end-active",
        "reward-redemption",
        "prediction-end",
        "prediction-end-active",
        "prediction-resolve-latest",
      ].some((type) => item.key.endsWith(`.${type}`)),
  ),
  ...(["terminated", "archived"] as const).map((status) =>
    choice(
      `twitch.poll-end-active.${status}`,
      { root: "twitch", group: "polls" },
      status === "terminated" ? "Terminate active poll" : "Archive active poll",
      () => ({
        type: "platform",
        operation: { type: "poll-end-active", provider: "twitch", status },
      }),
    ),
  ),
  ...(["monitored", "none"] as const).map((status) =>
    choice(
      `twitch.suspicious-status.${status}`,
      { root: "twitch", group: "moderation" },
      status === "none" ? "Remove suspicious status" : "Add suspicious status",
      () => ({
        type: "platform",
        operation: {
          type: "suspicious-status",
          provider: "twitch",
          status,
          userLogin: "{{username}}",
        },
      }),
    ),
  ),
  ...(["moderator", "vip"] as const).flatMap((role) =>
    (["add", "remove"] as const).map((action) =>
      choice(
        `twitch.${role}.${action}`,
        { root: "twitch", group: "moderation" },
        `${action === "add" ? "Add" : "Remove"} ${role === "vip" ? "VIP" : "moderator"}`,
        () => ({
          type: "platform",
          operation: {
            type: "role-update",
            provider: "twitch",
            role,
            action,
            userLogin: "{{username}}",
          },
        }),
      ),
    ),
  ),
  ...(["twitch", "kick"] as const).flatMap((provider) =>
    (["ban", "timeout", "unban"] as const).map((action) =>
      choice(
        `${provider}.${action}`,
        { root: provider, group: "moderation" },
        { ban: "Ban viewer", timeout: "Timeout viewer", unban: "Unban viewer" }[
          action
        ],
        () => ({
          type: "platform",
          operation: {
            type: "moderate",
            provider,
            userId: "{{user_id}}",
            action,
            duration: 600,
          },
        }),
      ),
    ),
  ),
  ...(["ban", "timeout"] as const).map((action) =>
    choice(
      `youtube.${action}`,
      { root: "youtube", group: "moderation" },
      action === "ban" ? "Ban viewer" : "Timeout viewer",
      () => ({
        type: "platform",
        operation: {
          type: "moderate",
          provider: "youtube",
          userId: "{{user_id}}",
          action,
          ...(action === "timeout" ? { duration: 600 } : {}),
        },
      }),
    ),
  ),
  ...(["twitch", "kick"] as const).flatMap((provider) =>
    (["ban", "timeout", "unban", "untimeout"] as const).map((action) =>
      choice(
        `${provider}.${action}.login`,
        { root: provider, group: "moderation" },
        {
          ban: "Ban user by login",
          timeout: "Timeout user by login",
          unban: "Unban user by login",
          untimeout: "Untimeout user",
        }[action],
        () => ({
          type: "platform",
          operation: {
            type: "moderate",
            provider,
            userLogin: "{{username}}",
            action,
            ...(action === "timeout" ? { duration: 600 } : {}),
          },
        }),
      ),
    ),
  ),
  ...(["slow", "followers", "subscribers", "emotes"] as const).flatMap((mode) =>
    [true, false].map((enabled) =>
      choice(
        `twitch.${mode}.${enabled}`,
        { root: "twitch", group: "chat" },
        `${enabled ? "Enable" : "Disable"} ${mode} mode`,
        () => ({
          type: "platform",
          operation: { type: "chat-mode", provider: "twitch", mode, enabled },
        }),
      ),
    ),
  ),
  ...(["twitch", "kick"] as const).flatMap((provider) =>
    (["fulfilled", "canceled"] as const).map((status) =>
      choice(
        `${provider}.redemption.${status}`,
        { root: provider, group: "rewards" },
        status === "fulfilled" ? "Fulfill redemption" : "Cancel redemption",
        () => ({
          type: "platform",
          operation: {
            type: "reward-redemption",
            provider,
            rewardId: "{{reward_id}}",
            redemptionId: "{{redemption_id}}",
            status,
          },
        }),
      ),
    ),
  ),
  ...(["index", "title"] as const).map((type) =>
    choice(
      `twitch.prediction.resolve.latest.${type}`,
      { root: "twitch", group: "polls" },
      type === "index"
        ? "Resolve latest prediction by index"
        : "Resolve latest prediction by title",
      () => ({
        type: "platform",
        operation: {
          type: "prediction-resolve-latest",
          provider: "twitch",
          winner: type === "index" ? { type, index: 0 } : { type, title: "" },
        },
      }),
    ),
  ),
  ...(["locked", "canceled"] as const).map((status) =>
    choice(
      `twitch.prediction.active.${status}`,
      { root: "twitch", group: "polls" },
      status === "locked"
        ? "Lock active prediction"
        : "Cancel active prediction",
      () => ({
        type: "platform",
        operation: {
          type: "prediction-end-active",
          provider: "twitch",
          status,
        },
      }),
    ),
  ),
  ...(["locked", "canceled", "resolved"] as const).map((status) =>
    choice(
      `twitch.prediction.${status}`,
      { root: "twitch", group: "polls" },
      {
        locked: "Lock prediction",
        canceled: "Cancel prediction",
        resolved: "Resolve prediction",
      }[status],
      () => ({
        type: "platform",
        operation: {
          type: "prediction-end",
          provider: "twitch",
          predictionId: "{{result.prediction.prediction_id}}",
          resolution:
            status === "resolved"
              ? { status, winningOutcomeId: "" }
              : { status },
        },
      }),
    ),
  ),
  ...(["active", "inactive", "toggle"] as const).map((state) =>
    obs(
      `audio-track.${state}`,
      `${state === "active" ? "Activate" : state === "inactive" ? "Deactivate" : "Toggle"} audio track`,
      "audio",
      { type: "audio-track", name: "", track: 1, state },
    ),
  ),
  obs("audio-balance", "Set audio balance", "audio", {
    type: "audio-balance",
    name: "",
    balance: 0.5,
  }),
  obs("audio-sync", "Set audio sync offset", "audio", {
    type: "audio-sync",
    name: "",
    milliseconds: 0,
  }),
  obs("browser-refresh", "Refresh browser source", "scenes", {
    type: "browser-refresh",
    name: "",
  }),
  ...[true, false].map((enabled) =>
    obs(
      `studio-mode.${enabled}`,
      `${enabled ? "Enable" : "Disable"} studio mode`,
      "scenes",
      { type: "studio-mode", enabled },
    ),
  ),
  ...[true, false].map((streaming) =>
    obs(
      `stream-state.${streaming}`,
      streaming ? "Start broadcast" : "Stop broadcast",
      "outputs",
      { type: "stream-state", streaming },
    ),
  ),
  ...[true, false].map((paused) =>
    obs(
      `record-pause.${paused}`,
      paused ? "Pause recording" : "Resume recording",
      "outputs",
      { type: "record-pause", paused },
    ),
  ),
  obs("record-chapter", "Create recording chapter", "outputs", {
    type: "record-chapter",
    chapterName: "",
  }),
  obs("scene", "Switch scene", "scenes", { type: "scene", name: "" }),
  ...[true, false].flatMap((value) => [
    obs(`mute.${value}`, value ? "Mute input" : "Unmute input", "audio", {
      type: "mute",
      name: "",
      value,
    }),
    obs(
      `record.${value}`,
      value ? "Start recording" : "Stop recording",
      "outputs",
      {
        type: "record",
        value,
      },
    ),
    obs(`source.${value}`, value ? "Show source" : "Hide source", "scenes", {
      type: "source",
      scene: "",
      name: "",
      visible: value,
    }),
    obs(
      `filter.${value}`,
      value ? "Enable filter" : "Disable filter",
      "scenes",
      {
        type: "filter",
        name: "",
        filter: "",
        enabled: value,
      },
    ),
  ]),
  obs("volume", "Set input volume", "audio", {
    type: "volume",
    name: "",
    value: 1,
  }),
  obs("text", "Set text source", "scenes", {
    type: "input-text",
    name: "",
    text: "",
  }),
  obs("url", "Set browser source URL", "scenes", {
    type: "input-url",
    name: "",
    url: "",
  }),
  obs("file", "Set image or media file", "scenes", {
    type: "input-file",
    name: "",
    path: "",
  }),
  obs("random-source-visible", "Show a random hidden source", "scenes", {
    type: "random-source-visible",
    target: { type: "scene", scene: "" },
  }),
  obs("random-filter-state", "Set a random filter state", "scenes", {
    type: "random-filter-state",
    target: { type: "scene", scene: "" },
    state: "enabled",
  }),
  obs("filter-state", "Set scene or source filter state", "scenes", {
    type: "filter-state",
    target: { type: "scene", scene: "" },
    filter: "",
    state: "enabled",
  }),
  obs("hide-filters", "Disable all scene or source filters", "scenes", {
    type: "hide-filters",
    target: { type: "scene", scene: "" },
  }),
  obs("hide-sources", "Hide scene or group sources", "scenes", {
    type: "hide-sources",
    target: { type: "scene", scene: "" },
  }),
  obs("screenshot", "Save screenshot", "scenes", {
    type: "screenshot",
    target: { type: "scene", scene: "" },
    directory: "",
    filename: "screenshot.png",
    format: "png",
    quality: -1,
    width: 1920,
    height: 1080,
  }),
  obs("color-source", "Set color source color", "scenes", {
    type: "color-source",
    scene: "",
    name: "",
    color: { mode: "fixed", rgba: "#FFFFFFFF" },
  }),
  obs("flip", "Flip source", "scenes", {
    type: "flip",
    scene: "",
    name: "",
    axis: "horizontal",
  }),
  obs("rotate", "Rotate source", "scenes", {
    type: "rotate",
    scene: "",
    name: "",
    degrees: 0,
    mode: "absolute",
  }),
  obs("transform", "Set source position, scale and rotation", "scenes", {
    type: "transform",
    scene: "",
    name: "",
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
  }),
  ...obsMediaActions.map((action) =>
    obs(
      `media.${action}`,
      `${action[0].toUpperCase() + action.slice(1)} media`,
      "scenes",
      { type: "media", name: "", action },
    ),
  ),
  ...(["start", "stop", "save"] as const).map((action) =>
    obs(
      `replay.${action}`,
      `${action[0].toUpperCase() + action.slice(1)} replay buffer`,
      "outputs",
      { type: "replay", action },
    ),
  ),
  ...(
    Object.keys(
      AutomationObsReadSchemas,
    ) as (keyof typeof AutomationObsReadSchemas)[]
  ).map((type) =>
    choice(
      `obs.read.${type}`,
      { root: "obs", group: "state" },
      `Read ${type.replaceAll("-", " ")}`,
      () => ({
        type: "obs-read",
        operation: newAutomationObsRead(type),
        output: "obs",
      }),
    ),
  ),
  ...Object.entries(calculations)
    .filter(([key]) => key !== "arithmetic" && key !== "text")
    .map(([key, { label, create }]) =>
      choice(
        `calculate.${key}`,
        { root: "data", group: "collections" },
        label,
        () => ({
          type: "calculate",
          key: "result",
          operation: create(),
        }),
      ),
    ),
  ...(
    ["add", "subtract", "multiply", "divide", "modulo", "power"] as const
  ).map((operator) =>
    choice(
      `calculate.${operator}`,
      { root: "data", group: "numbers" },
      {
        add: "Add numbers",
        subtract: "Subtract numbers",
        multiply: "Multiply numbers",
        divide: "Divide numbers",
        modulo: "Remainder",
        power: "Raise to a power",
      }[operator],
      () => ({
        type: "calculate",
        key: "result",
        operation: { type: "arithmetic", operator, left: "0", right: "1" },
      }),
    ),
  ),
  ...(["uppercase", "lowercase", "trim", "length"] as const).map((operator) =>
    choice(
      `calculate.${operator}`,
      { root: "data", group: "text" },
      {
        uppercase: "Uppercase text",
        lowercase: "Lowercase text",
        trim: "Trim whitespace",
        length: "Text length",
      }[operator],
      () => ({
        type: "calculate",
        key: "result",
        operation: { type: "text", operator, value: "" },
      }),
    ),
  ),
  ...(
    [
      "local",
      "global",
      "viewer",
      "temporary_global",
      "temporary_viewer",
      "stream_viewer",
    ] as const
  ).flatMap((scope) =>
    (["set", "increment"] as const).map((operation) =>
      choice(
        `value.${scope}.${operation}`,
        { root: "data", group: "variables" },
        `${operation === "set" ? "Set" : "Increment"} ${{ local: "local", global: "global", viewer: "viewer", temporary_global: "temporary global", temporary_viewer: "temporary viewer", stream_viewer: "viewer this stream" }[scope]} value`,
        () => ({
          type: "value",
          scope,
          key: "",
          operation,
          value: operation === "set" ? "" : 1,
        }),
      ),
    ),
  ),
  ...(
    [
      "if",
      "switch",
      "random",
      "repeat",
      "foreach",
      "while",
      "try",
      "break",
      "continue",
      "stop",
      "delay",
      "script",
      "log",
      "call",
      "enqueue",
      "condition",
      "alert",
    ] as const
  ).map((type) =>
    choice(
      `core.${type}`,
      instructionPlacement[type],
      {
        if: "If / Else",
        switch: "Switch on value",
        random: "Choose random branch",
        repeat: "Repeat steps",
        foreach: "For each item",
        while: "While condition",
        try: "Try / Recover",
        break: "Break loop",
        continue: "Continue loop",
        stop: "Stop action",
        delay: "Wait",
        script: "TypeScript action",
        log: "Write log",
        call: "Run action inline",
        enqueue: "Queue action",
        condition: "Check condition",
        alert: "Play published alert",
      }[type],
      steps[type],
    ),
  ),
  choice(
    "signal.emit",
    { root: "automations", group: "signals" },
    "Emit signal",
    () => ({
      type: "signal",
      operation: { type: "emit", name: "", correlation: "", fields: {} },
      output: "signal",
    }),
  ),
  choice(
    "signal.wait",
    { root: "automations", group: "signals" },
    "Wait for signal",
    steps.signal,
  ),
  ...(
    ["add", "get", "search", "show", "random", "count", "remove"] as const
  ).map((type) =>
    choice(
      `quote.${type}`,
      { root: "stream", group: "quotes" },
      `${{ add: "Add", get: "Get", search: "Search", show: "Show", random: "Random", count: "Count", remove: "Delete" }[type]} quote${type === "count" ? "s" : ""}`,
      () => ({
        type: "quote",
        operation:
          type === "add"
            ? { type, text: "", author: "" }
            : type === "search"
              ? { type, by: "text", query: "" }
              : type === "get" || type === "show" || type === "remove"
                ? { type, id: "" }
                : { type },
        output: "quote",
      }),
    ),
  ),
  ...(["sound-file", "sound-folder"] as const).map((type) =>
    choice(
      `audio.${type}`,
      { root: "stream", group: "audio" },
      type === "sound-file" ? "Play sound file" : "Play sound from folder",
      () => ({
        type: "audio",
        operation: {
          path: "",
          deviceId: "",
          volume: 1,
          name: "",
          useFilename: true,
          wait: true,
          ...(type === "sound-folder" ? { type, recursive: false } : { type }),
        },
      }),
    ),
  ),
  choice(
    "audio.stop",
    { root: "stream", group: "audio" },
    "Stop named sound",
    () => ({ type: "audio", operation: { type: "stop", name: "" } }),
  ),
  choice(
    "audio.stop-all",
    { root: "stream", group: "audio" },
    "Stop all sounds",
    () => ({ type: "audio", operation: { type: "stop-all" } }),
  ),
  choice(
    "audio.sound",
    { root: "stream", group: "audio" },
    "Play sound",
    steps.audio,
  ),
  choice(
    "audio.voices",
    { root: "stream", group: "audio" },
    "List speech voices",
    () => ({ type: "audio", operation: { type: "voices" }, output: "speech" }),
  ),
  choice(
    "audio.speech-stop",
    { root: "stream", group: "audio" },
    "Stop named speech",
    () => ({ type: "audio", operation: { type: "speech-stop", name: "" } }),
  ),
  choice(
    "audio.speech",
    { root: "stream", group: "audio" },
    "Text to speech",
    () => ({
      type: "audio",
      operation: {
        type: "speech",
        text: "",
        voice: "",
        rate: 1,
        pitch: 1,
        volume: 1,
      },
    }),
  ),
  choice(
    "streamlabs.wheel",
    { root: "streamlabs", group: "wheel" },
    "Spin wheel",
    steps["streamlabs-wheel"],
  ),
  choice(
    "discord.send",
    { root: "discord", group: "messages" },
    "Send webhook message",
    steps.discord,
  ),
  ...(["GET", "POST", "PUT", "PATCH", "DELETE"] as const).map((method) =>
    choice(
      `http.${method}`,
      { root: "system", group: "http" },
      `${method} request`,
      () => ({
        type: "http",
        request: { url: "", method, select: {} },
        output: "http",
      }),
    ),
  ),
  ...(["note-on", "note-off", "control", "program"] as const).map((kind) =>
    choice(
      `midi.${kind}`,
      { root: "system", group: "midi" },
      `Send ${kind}`,
      () => ({
        type: "midi",
        message: { port: "", channel: 1, kind, number: 60, value: 127 },
      }),
    ),
  ),
];

export const stepCatalog: readonly StepChoice[] = choices.sort(
  compareAutomationPlacement,
);

/** Only discriminants identify a menu choice; user-entered values never do. */
function choiceIdentity(step: AutomationStep): string {
  const operation =
    "operation" in step && typeof step.operation === "object"
      ? step.operation
      : undefined;
  const keys = [
    "type",
    "provider",
    "action",
    "mode",
    "role",
    "status",
    "state",
    "operator",
    "scope",
    "enabled",
    "streaming",
    "paused",
  ] as const;
  const pick = (value: object) =>
    keys.flatMap((key) =>
      key in value ? [[key, (value as Record<string, unknown>)[key]]] : [],
    );
  return JSON.stringify([
    pick(step),
    "operation" in step && typeof step.operation === "string"
      ? step.operation
      : undefined,
    operation && pick(operation),
    operation &&
      ("userLogin" in operation ||
        (step.type === "platform" &&
          step.operation.provider !== "youtube" &&
          (step.operation.type === "user-group-add" ||
            step.operation.type === "user-group-remove"))),
    step.type === "chat" && Boolean(step.replyToMessageId),
    step.type === "http" && step.request.method,
    step.type === "midi" && step.message.kind,
    step.type === "obs-request" &&
      ("mode" in step.request && step.request.mode === "custom"
        ? "custom"
        : "reviewed"),
    step.type === "platform" &&
      step.operation.type === "prediction-end" &&
      step.operation.resolution.status,
    step.type === "platform" &&
      step.operation.type === "prediction-resolve-latest" &&
      step.operation.winner.type,
    step.type === "obs" &&
    "value" in step.operation &&
    typeof step.operation.value === "boolean"
      ? step.operation.value
      : undefined,
    step.type === "obs" && "visible" in step.operation
      ? step.operation.visible
      : undefined,
  ]);
}
export function automationStepChoice(
  step: AutomationStep,
): StepChoice | undefined {
  const identity = choiceIdentity(step);
  return (
    stepCatalog.find(
      (choice) => choiceIdentity(choice.create()) === identity,
    ) ??
    stepCatalog.find((choice) => {
      const candidate = choice.create();
      return (
        candidate.type === step.type &&
        (!("provider" in candidate) ||
          ("provider" in step && candidate.provider === step.provider)) &&
        (!("operation" in candidate) ||
          typeof candidate.operation !== "object" ||
          ("operation" in step &&
            typeof step.operation === "object" &&
            candidate.operation.type === step.operation.type &&
            (!("provider" in candidate.operation) ||
              ("provider" in step.operation &&
                candidate.operation.provider === step.operation.provider))))
      );
    })
  );
}

/** Explicit compatible transitions keep user input without carrying provider-owned identifiers. */
export function changeAutomationStepChoice(
  current: AutomationStep,
  choice: StepChoice,
): AutomationStep {
  if (automationStepChoice(current)?.key === choice.key) return current;
  const next = choice.create();
  // A replacement block wraps the existing step, which retains its own metadata.
  if (isAutomationBlockType(next.type)) return next;
  let replacement = next;
  if (
    (current.type === "obs" ||
      current.type === "obs-read" ||
      current.type === "obs-request") &&
    (next.type === "obs" ||
      next.type === "obs-read" ||
      next.type === "obs-request") &&
    current.connectionId !== undefined
  ) {
    replacement = { ...next, connectionId: current.connectionId };
  } else if (current.type === "value" && next.type === "value") {
    replacement = {
      ...next,
      key: current.key,
      value:
        next.operation === "increment" && typeof current.value !== "number"
          ? 1
          : current.value,
    };
  } else if (
    current.type === "platform" &&
    next.type === "platform" &&
    current.operation.type === next.operation.type &&
    isUserGroupOperation(current.operation)
  ) {
    // Local groups span providers. Only the user identity needs to reset.
    const transition = changePlatformOperationProvider(
      current.operation,
      next.operation.provider,
    );
    if (transition.status === "supported")
      replacement = { ...current, operation: transition.operation };
  } else if (
    current.type === "platform" &&
    next.type === "platform" &&
    current.operation.type === "title" &&
    next.operation.type === "title"
  ) {
    replacement = {
      ...next,
      operation: { ...next.operation, text: current.operation.text },
      ...(current.output ? { output: current.output } : {}),
    };
  } else if (current.type === "chat" && next.type === "chat") {
    replacement = {
      ...next,
      text: current.text,
      ...(current.output ? { output: current.output } : {}),
    };
  }
  return {
    ...replacement,
    ...(current.enabled === undefined ? {} : { enabled: current.enabled }),
    ...(current.comment === undefined ? {} : { comment: current.comment }),
  };
}
