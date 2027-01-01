import * as Schema from "effect/Schema";
import { bindCatalog } from "./automation-catalog-core";
import {
  AutomationObsOperationSchemas,
  type AutomationObsOperation,
} from "./automation";
import type { AutomationRuntimeFields } from "./automation-value";
import { obsScreenshotPath } from "./automation-obs-screenshot";
import {
  obsFilterResultCapacity,
  obsFilterPreview,
} from "./automation-obs-filters";
import {
  randomVisibilityResultCapacity,
  visibilityResultCapacity,
  visibilityPlanResult,
  visibilityResult,
} from "./automation-obs-visibility";
const acknowledged = Schema.Struct({ acknowledged: Schema.Boolean });
const confirmed = Schema.Struct({ confirmed: Schema.Boolean });
const empty = Schema.Void;
const operation = <const S extends Schema.Top>(output: S) => ({
  output,
  policy: { effect: "write", retry: "never" } as const,
});
type Definitions = {
  [K in AutomationObsOperation["type"]]: {
    output: Schema.Top;
    policy: { effect: "write"; retry: "never" };
    execution: {
      owner: "source" | "media" | "adapter";
      owned: boolean;
      prepared: boolean;
      progress: boolean;
      randomSelection: boolean;
    };
    capacity: (
      operation: Extract<AutomationObsOperation, { type: K }>,
      draw?: number,
    ) => AutomationRuntimeFields | undefined;
    preview: (
      operation: Extract<AutomationObsOperation, { type: K }>,
      draw?: number,
    ) => AutomationRuntimeFields | undefined;
  };
};
const progress = {
  changed: Schema.Boolean,
  selected_count: Schema.Number,
  acknowledged_count: Schema.Number,
  rejected_count: Schema.Number,
  uncertain_count: Schema.Number,
  unattempted_count: Schema.Number,
};
const filters = Schema.Struct({
  ...progress,
  source_uuid: Schema.NullOr(Schema.String),
  selected_filter_name: Schema.optional(Schema.NullOr(Schema.String)),
  filter_enabled: Schema.optional(Schema.NullOr(Schema.Boolean)),
});
const visibility = Schema.Struct({
  ...progress,
  selected_source_name: Schema.optional(Schema.NullOr(Schema.String)),
  selected_source_uuid: Schema.optional(Schema.NullOr(Schema.String)),
  selected_scene_item_id: Schema.optional(Schema.NullOr(Schema.Number)),
});
const sourceSettings = Schema.Struct({
  confirmed: Schema.Boolean,
  acknowledged: Schema.Boolean,
});
export const obsActionCatalog = bindCatalog(AutomationObsOperationSchemas, {
  scene: {
    ...operation(acknowledged),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
  },
  mute: {
    ...operation(
      Schema.Struct({
        acknowledged: Schema.Boolean,
        changed: Schema.Boolean,
        muted: Schema.Boolean,
      }),
    ),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: false, changed: false, muted: false }),
    preview: (operation) => ({
      acknowledged: true,
      changed: true,
      muted: operation.value === "toggle" ? true : operation.value,
    }),
  },
  volume: {
    ...operation(empty),
    execution: {
      owner: "adapter",
      owned: false,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  record: {
    ...operation(empty),
    execution: {
      owner: "adapter",
      owned: false,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  "record-chapter": {
    ...operation(
      Schema.Struct({
        success: Schema.Boolean,
        acknowledged: Schema.Boolean,
        chapter_name: Schema.String,
      }),
    ),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: (operation) => ({
      success: true,
      acknowledged: true,
      chapter_name: operation.chapterName,
    }),
    preview: (operation) => ({
      success: true,
      acknowledged: true,
      chapter_name: operation.chapterName,
    }),
  },
  "record-pause": {
    ...operation(
      Schema.Struct({
        confirmed: Schema.Boolean,
        recording: Schema.Boolean,
        recording_paused: Schema.Boolean,
        changed: Schema.Boolean,
      }),
    ),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({
      confirmed: false,
      recording: false,
      recording_paused: false,
      changed: false,
    }),
    preview: (operation) => ({
      confirmed: true,
      recording: true,
      recording_paused: operation.paused,
      changed: true,
    }),
  },
  "stream-state": {
    ...operation(acknowledged),
    execution: {
      owner: "adapter",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: false }),
    preview: () => ({ acknowledged: true }),
  },
  screenshot: {
    ...operation(
      Schema.Struct({
        acknowledged: Schema.Boolean,
        screenshot_file: Schema.String,
      }),
    ),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: (operation) => ({
      acknowledged: true,
      screenshot_file: obsScreenshotPath(operation),
    }),
    preview: (operation) => ({
      acknowledged: true,
      screenshot_file: obsScreenshotPath(operation),
    }),
  },
  "filter-state": {
    ...operation(filters),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: true,
      randomSelection: false,
    },
    capacity: () => obsFilterResultCapacity(true),
    preview: () => obsFilterPreview(true),
  },
  "hide-filters": {
    ...operation(filters),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: true,
      randomSelection: false,
    },
    capacity: () => obsFilterResultCapacity(false),
    preview: () => obsFilterPreview(false),
  },
  "random-filter-state": {
    ...operation(filters),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: true,
      randomSelection: true,
    },
    capacity: () => obsFilterResultCapacity(true),
    preview: () => obsFilterPreview(true),
  },
  "hide-sources": {
    ...operation(visibility),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: true,
      randomSelection: false,
    },
    capacity: () => visibilityResultCapacity,
    preview: () => visibilityResult(0),
  },
  "random-source-visible": {
    ...operation(visibility),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: true,
      randomSelection: true,
    },
    capacity: () => randomVisibilityResultCapacity,
    preview: (_operation, draw) =>
      visibilityPlanResult({
        container_uuid: "preview",
        items: [],
        selection_draw: draw,
      }),
  },
  "audio-track": {
    ...operation(
      Schema.Struct({
        acknowledged: Schema.Boolean,
        track: Schema.Number,
        enabled: Schema.Boolean,
      }),
    ),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: (operation) => ({
      acknowledged: true,
      track: operation.track,
      enabled: false,
    }),
    preview: (operation) => ({
      acknowledged: true,
      track: operation.track,
      enabled: operation.state !== "inactive",
    }),
  },
  "audio-balance": {
    ...operation(confirmed),
    execution: {
      owner: "adapter",
      owned: false,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  "audio-sync": {
    ...operation(confirmed),
    execution: {
      owner: "adapter",
      owned: false,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  "studio-mode": {
    ...operation(confirmed),
    execution: {
      owner: "adapter",
      owned: false,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  "browser-refresh": {
    ...operation(confirmed),
    execution: {
      owner: "adapter",
      owned: false,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  "input-text": {
    ...operation(sourceSettings),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ confirmed: true, acknowledged: true }),
    preview: () => ({ confirmed: true, acknowledged: true }),
  },
  "input-url": {
    ...operation(sourceSettings),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ confirmed: true, acknowledged: true }),
    preview: () => ({ confirmed: true, acknowledged: true }),
  },
  "input-file": {
    ...operation(sourceSettings),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ confirmed: true, acknowledged: true }),
    preview: () => ({ confirmed: true, acknowledged: true }),
  },
  "color-source": {
    ...operation(acknowledged),
    execution: {
      owner: "source",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
  },
  flip: {
    ...operation(acknowledged),
    execution: {
      owner: "source",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
  },
  rotate: {
    ...operation(acknowledged),
    execution: {
      owner: "source",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
  },
  transform: {
    ...operation(confirmed),
    execution: {
      owner: "source",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ confirmed: true }),
    preview: () => ({ confirmed: true }),
  },
  replay: {
    ...operation(
      Schema.Struct({
        status: Schema.String,
        acknowledged: Schema.Boolean,
        replay_path: Schema.optional(Schema.NullOr(Schema.String)),
        active: Schema.optional(Schema.Boolean),
        confirmed: Schema.optional(Schema.Boolean),
        changed: Schema.optional(Schema.Boolean),
      }),
    ),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: (operation): AutomationRuntimeFields =>
      operation.action === "save"
        ? { status: "accepted", acknowledged: true, replay_path: null }
        : {
            status: "accepted",
            active: false,
            confirmed: false,
            changed: false,
            acknowledged: false,
          },
    preview: (operation): AutomationRuntimeFields =>
      operation.action === "save"
        ? { status: "accepted", acknowledged: true, replay_path: null }
        : {
            status: "accepted",
            active: operation.action === "start",
            confirmed: true,
            changed: true,
            acknowledged: true,
          },
  },
  source: {
    ...operation(
      Schema.Struct({
        acknowledged: Schema.Boolean,
        changed: Schema.Boolean,
        visible: Schema.Boolean,
      }),
    ),
    execution: {
      owner: "source",
      owned: true,
      prepared: true,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: false, changed: false, visible: false }),
    preview: (operation) => ({
      acknowledged: true,
      changed: true,
      visible: operation.visible === "toggle" ? true : operation.visible,
    }),
  },
  filter: {
    ...operation(empty),
    execution: {
      owner: "source",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => undefined,
    preview: () => undefined,
  },
  media: {
    ...operation(acknowledged),
    execution: {
      owner: "media",
      owned: true,
      prepared: false,
      progress: false,
      randomSelection: false,
    },
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
  },
} satisfies Definitions);

export function obsExecutionOutput(
  operation: AutomationObsOperation,
  mode: "capacity" | "preview",
  draw?: number,
) {
  const handler = obsActionCatalog[operation.type][mode] as (
    operation: AutomationObsOperation,
    draw?: number,
  ) => AutomationRuntimeFields | undefined;
  return handler(operation, draw);
}
