import * as Schema from "effect/Schema";
import { EngineRequestError } from "./client.ts";
import type { EngineRequests, EngineResults } from "@stream3/contracts";
import {
  ObsItemPropertiesSchema,
  ObsItemPropertiesResultSchema,
  type ObsItemPropertiesResult,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
const text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(2000),
);
const uuid = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const natural = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
function publicDecode<A>(decode: (value: unknown) => A): (value: unknown) => A {
  return (value) => {
    try {
      return decode(value);
    } catch {
      throw new Error(
        "The production engine returned invalid or oversized item properties. Refresh and choose a smaller source group.",
      );
    }
  };
}
const items = publicDecode(
  Schema.decodeUnknownSync(
    Schema.Array(
      Schema.Struct({
        sceneItemId: natural,
        sourceUuid: uuid,
        sourceName: text,
        isGroup: Schema.NullOr(Schema.Boolean),
        inputKind: Schema.NullOr(text),
        sceneItemEnabled: Schema.Boolean,
        sceneItemLocked: Schema.Boolean,
        sceneItemTransform: Schema.Record(Schema.String, Schema.Unknown),
      }),
    ).check(Schema.isMaxLength(256)),
  ),
);
const scenes = publicDecode(
  Schema.decodeUnknownSync(
    Schema.Array(Schema.Struct({ sceneUuid: uuid, sceneName: text })).check(
      Schema.isMaxLength(1000),
    ),
  ),
);
const decodeItem = publicDecode(
  Schema.decodeUnknownSync(ObsItemPropertiesSchema),
);
const decodeResult = publicDecode(
  Schema.decodeUnknownSync(ObsItemPropertiesResultSchema),
);
const boolean = publicDecode(Schema.decodeUnknownSync(Schema.Boolean));
type Item = ReturnType<typeof items>[number];
const identity = (list: readonly Item[]) =>
  JSON.stringify(
    list.map((item) => [
      item.sceneItemId,
      item.sourceUuid,
      item.sourceName,
      item.isGroup,
      item.inputKind,
    ]),
  );

/** One engine command chain, retained after caller cancellation until the engine settles. */
export class ObsItemPropertiesRead {
  private busy = false;
  constructor(private readonly client: ObsRequests) {}
  async execute(
    scene: string,
    name: string,
    check: () => void,
    supported: (request: string) => boolean,
    signal?: AbortSignal,
  ): Promise<ObsItemPropertiesResult> {
    if (this.busy)
      throw new Error(
        "An item-properties read is still pending. Wait before retrying.",
      );
    if (!scene.trim() || !name.trim())
      throw new Error("Choose a scene and source to read.");
    if (signal?.aborted) throw new Error("Production read cancelled.");
    check();
    this.busy = true;
    let stopped = false;
    let reject!: (error: Error) => void;
    const interrupted = new Promise<never>((_, fail) => {
      reject = fail;
    });
    const stop = () => {
      stopped = true;
      reject(
        new Error(
          "Item-properties read cancelled or timed out. Run it again for fresh state.",
        ),
      );
    };
    const timer = setTimeout(stop, 8000);
    signal?.addEventListener("abort", stop, { once: true });
    const current = () => {
      if (stopped || signal?.aborted)
        throw new Error("Production read cancelled.");
      check();
    };
    const call = async <T extends keyof EngineRequests>(
      request: T,
      data?: EngineRequests[T],
    ): Promise<EngineResults[T]> => {
      current();
      if (!supported(request))
        throw new Error(
          `The production engine does not support ${request}. Refresh or update stream3.`,
        );
      let result: EngineResults[T];
      try {
        result = await this.client.call(request, data);
      } catch (error) {
        if (
          error instanceof EngineRequestError &&
          error.code === 604 &&
          request === "GetInputMute"
        )
          throw error;
        throw new Error(
          `The production engine could not complete ${request}. Check the connection and selected source before retrying.`,
        );
      }
      current();
      return result;
    };
    const work = (async () => {
      const resolveScene = async () => {
        const list = scenes((await call("GetSceneList")).scenes);
        const matches = list.filter((item) => item.sceneName === scene);
        if (matches.length !== 1)
          throw new Error(
            "Scene is missing or ambiguous. Refresh the scene selection.",
          );
        return matches[0];
      };
      const selected = await resolveScene();
      const snapshots: { uuid: string; group: boolean; identity: string }[] =
        [];
      const readList = async (container: string, group: boolean) => {
        const result = group
          ? await call("GetGroupSceneItemList", { sceneUuid: container })
          : await call("GetSceneItemList", { sceneUuid: container });
        const list = items(result.sceneItems);
        if (new Set(list.map((item) => item.sceneItemId)).size !== list.length)
          throw new Error(
            "The production engine returned duplicate scene item identities.",
          );
        return list;
      };
      const capture = async (container: string, group: boolean) => {
        const list = await readList(container, group);
        snapshots.push({ uuid: container, group, identity: identity(list) });
        return list;
      };
      const rootList = await capture(selected.sceneUuid, false);
      const matches = rootList.filter((item) => item.sourceName === name);
      if (matches.length !== 1)
        throw new Error(
          "Source placement is missing or ambiguous. Choose a unique direct scene item.",
        );
      const project = async (item: Item, container: string) => {
        let muted: boolean | null = null;
        let muteStatus: "available" | "not-audio" | "not-input" = "not-input";
        if (item.inputKind !== null) {
          try {
            muted = boolean(
              (await call("GetInputMute", { inputUuid: item.sourceUuid }))
                .inputMuted,
            );
            muteStatus = "available";
          } catch (error) {
            current();
            if (error instanceof EngineRequestError && error.code === 604)
              muteStatus = "not-audio";
            else throw error;
          }
        }
        const t = item.sceneItemTransform;
        return decodeItem({
          container_uuid: container,
          scene_item_id: item.sceneItemId,
          source_uuid: item.sourceUuid,
          name: item.sourceName,
          is_group: item.isGroup === true,
          visible: item.sceneItemEnabled,
          locked: item.sceneItemLocked,
          muted,
          mute_status: muteStatus,
          position_x: t.positionX,
          position_y: t.positionY,
          position_alignment: t.alignment,
          rotation: t.rotation,
          scale_x: t.scaleX,
          scale_y: t.scaleY,
          scale_filter: null,
          source_width: t.sourceWidth,
          source_height: t.sourceHeight,
          width: t.width,
          height: t.height,
          bounds_type: t.boundsType,
          bounds_alignment: t.boundsAlignment,
          bounds_width: t.boundsWidth,
          bounds_height: t.boundsHeight,
          crop_left: t.cropLeft,
          crop_right: t.cropRight,
          crop_top: t.cropTop,
          crop_bottom: t.cropBottom,
          crop_to_bounds: t.cropToBounds === undefined ? null : t.cropToBounds,
        });
      };
      const root = matches[0];
      const item = await project(root, selected.sceneUuid);
      const children: Array<ObsItemPropertiesResult["group_children"][number]> =
        [];
      const descend = async (
        group: Item,
        parent: number | null,
        ancestors: readonly string[],
        depth: number,
      ): Promise<void> => {
        if (ancestors.includes(group.sourceUuid))
          throw new Error("Group hierarchy contains a cycle.");
        const list = await capture(group.sourceUuid, true);
        if (list.length && depth > 4)
          throw new Error("Item properties support at most four child levels.");
        for (const child of list) {
          if (children.length >= 12)
            throw new Error(
              "Item properties support at most 12 descendants. Choose a smaller group.",
            );
          const index = children.length;
          children.push({
            ...(await project(child, group.sourceUuid)),
            parent_index: parent,
          });
          if (child.isGroup)
            await descend(
              child,
              index,
              [...ancestors, group.sourceUuid],
              depth + 1,
            );
        }
      };
      if (root.isGroup) await descend(root, null, [], 1);
      for (const snapshot of snapshots) {
        if (
          identity(await readList(snapshot.uuid, snapshot.group)) !==
          snapshot.identity
        )
          throw new Error(
            "Scene structure changed during the read. Run it again for fresh state.",
          );
      }
      if ((await resolveScene()).sceneUuid !== selected.sceneUuid)
        throw new Error("Scene changed during the read.");
      current();
      return decodeResult({
        item,
        group_children: children,
        observed_at: Date.now(),
      });
    })();
    void work.then(
      () => {
        this.busy = false;
      },
      () => {
        this.busy = false;
      },
    );
    try {
      return await Promise.race([work, interrupted]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }
}
