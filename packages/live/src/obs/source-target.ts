import type { ObsStatePlan } from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { ObsAutomationError } from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const natural = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const scenesSchema = Schema.Struct({
  scenes: Schema.Array(
    Schema.Struct({ sceneName: text(2000), sceneUuid: text(200) }),
  ).check(Schema.isMaxLength(1000)),
});
const groupsSchema = Schema.Struct({
  groups: Schema.Array(text(2000)).check(Schema.isMaxLength(1000)),
});
const itemsSchema = Schema.Struct({
  sceneItems: Schema.Array(
    Schema.Struct({
      sceneItemId: natural,
      sourceName: text(2000),
      sourceUuid: text(200),
      isGroup: Schema.optional(Schema.NullOr(Schema.Boolean)),
    }),
  ).check(Schema.isMaxLength(256)),
});
const inputsSchema = Schema.Struct({
  inputs: Schema.Array(
    Schema.Struct({
      inputName: text(2000),
      inputUuid: text(200),
      inputKind: Schema.optional(text(200)),
    }),
  ).check(Schema.isMaxLength(1000)),
});
const versionSchema = Schema.Struct({
  availableRequests: Schema.Array(text(128)).check(Schema.isMaxLength(512)),
});
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}

/** Shared bounded target resolution, owned by the calling source command's lifetime. */
export async function obsSourceTarget(
  client: ObsRequests,
  operation: { name: string; scene?: string },
  check: () => void,
) {
  check();
  const requests = Schema.decodeUnknownSync(versionSchema)(
    await client.call("GetVersion"),
  ).availableRequests;
  check();
  const requireRequest = (request: string) => {
    if (!requests.includes(request))
      fail(
        "The production engine does not support the required source state requests.",
      );
    check();
  };
  const sceneName = operation.scene;
  const readItems = async (
    kind: "scene" | "group",
    name: string,
    uuid?: string,
  ) => {
    const request =
      kind === "scene" ? "GetSceneItemList" : "GetGroupSceneItemList";
    requireRequest(request);
    const list = Schema.decodeUnknownSync(itemsSchema)(
      await client.call(
        request,
        uuid ? { sceneUuid: uuid } : { sceneName: name },
      ),
    ).sceneItems;
    check();
    if (new Set(list.map((item) => item.sceneItemId)).size !== list.length)
      fail("The production engine returned ambiguous scene item identities.");
    return list;
  };
  const placement = async () => {
    requireRequest("GetSceneList");
    const scenes = Schema.decodeUnknownSync(scenesSchema)(
      await client.call("GetSceneList"),
    ).scenes;
    check();
    const matches = scenes.filter((scene) => scene.sceneName === sceneName);
    if (
      matches.length > 1 ||
      new Set(scenes.map((scene) => scene.sceneUuid)).size !== scenes.length
    )
      fail("Scene identity is ambiguous.");
    let kind: "scene" | "group" = "scene";
    let uuid = matches[0]?.sceneUuid;
    if (!uuid) {
      requireRequest("GetGroupList");
      const groups = Schema.decodeUnknownSync(groupsSchema)(
        await client.call("GetGroupList"),
      ).groups;
      check();
      if (groups.filter((name) => name === sceneName).length !== 1)
        fail("Choose an available, unambiguous scene or group.");
      if (
        scenes.length + groups.length > 1000 ||
        new Set(groups).size !== groups.length
      )
        fail("Group identity lookup exceeds the supported container limit.");
      let inspected = 0;
      const identities = new Set<string>();
      for (const container of [
        ...scenes.map((scene) => ({
          kind: "scene" as const,
          name: scene.sceneName,
          uuid: scene.sceneUuid,
        })),
        ...groups.map((name) => ({
          kind: "group" as const,
          name,
          uuid: undefined,
        })),
      ]) {
        const children = await readItems(
          container.kind,
          container.name,
          container.uuid,
        );
        inspected += children.length;
        if (inspected > 4096)
          fail(
            "Group identity lookup exceeds 4,096 inspected items. Use a smaller scene collection.",
          );
        for (const child of children)
          if (child.isGroup === true && child.sourceName === sceneName)
            identities.add(child.sourceUuid);
      }
      if (identities.size !== 1)
        fail(
          "Group identity is ambiguous or has no provable parent placement.",
        );
      uuid = [...identities][0];
      kind = "group";
    }
    const children = await readItems(kind, sceneName!, uuid);
    const selected = children.filter(
      (child) => child.sourceName === operation.name,
    );
    if (selected.length !== 1)
      fail(
        "Choose one unambiguous direct source placement in the selected scene or group.",
      );
    return {
      source_uuid: selected[0].sourceUuid,
      source_name: selected[0].sourceName,
      placement: {
        container_kind: kind,
        container_uuid: uuid,
        container_name: sceneName!,
        scene_item_id: selected[0].sceneItemId,
      },
    };
  };
  const input = async () => {
    requireRequest("GetInputList");
    const inputs = Schema.decodeUnknownSync(inputsSchema)(
      await client.call("GetInputList"),
    ).inputs;
    check();
    const matches = inputs.filter(
      (input) => input.inputName === operation.name,
    );
    if (
      matches.length !== 1 ||
      inputs.filter((input) => input.inputUuid === matches[0].inputUuid)
        .length !== 1
    )
      fail("Choose an available, unambiguous input.");
    return {
      source_uuid: matches[0].inputUuid,
      source_name: matches[0].inputName,
      input_kind: matches[0].inputKind,
    };
  };
  const identity = async (): Promise<
    Pick<ObsStatePlan, "source_uuid" | "source_name" | "placement">
  > => {
    if (sceneName !== undefined) return placement();
    const selected = await input();
    return {
      source_uuid: selected.source_uuid,
      source_name: selected.source_name,
    };
  };
  return { requireRequest, identity, input };
}
