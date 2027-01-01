import * as Schema from "effect/Schema";
import type { ObsRequests } from "./client.ts";
import {
  acknowledgedObsCommand,
  ObsAutomationError,
} from "./automation-command.ts";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));
const version = Schema.decodeUnknownSync(
  Schema.Struct({
    availableRequests: Schema.Array(text(128)).check(Schema.isMaxLength(512)),
  }),
);
const scenes = Schema.decodeUnknownSync(
  Schema.Struct({
    scenes: Schema.Array(
      Schema.Struct({ sceneName: text(2000), sceneUuid: text(200) }),
    ).check(Schema.isMaxLength(1000)),
  }),
);
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}

/** Bind the authored name to a fresh identity; acknowledgement does not imply transition completion. */
export async function setActiveScene(
  client: ObsRequests,
  name: string,
  check: () => void,
  onAttempt: () => void,
  complete: (result: { acknowledged: true }) => void,
  onRejected: (error: ObsAutomationError) => void,
) {
  check();
  if (!name || name.length > 2000) fail("Choose a valid scene name.");
  const advertised = version(await client.call("GetVersion"));
  check();
  if (
    ["GetSceneList", "SetCurrentProgramScene"].some(
      (request) => !advertised.availableRequests.includes(request),
    )
  )
    fail(
      "The production engine does not support scene selection requests. Refresh or update stream3.",
    );
  const select = async () => {
    check();
    const result = scenes(await client.call("GetSceneList"));
    check();
    const matches = result.scenes.filter((scene) => scene.sceneName === name);
    if (matches.length !== 1)
      fail("The scene is missing or ambiguous. Select a current scene.");
    const selected = matches[0]!;
    if (
      result.scenes.filter((scene) => scene.sceneUuid === selected.sceneUuid)
        .length !== 1
    )
      fail(
        "The production engine returned an ambiguous scene identity. Refresh the scene list.",
      );
    return selected;
  };
  const selected = await select();
  await acknowledgedObsCommand(
    (attempt) =>
      client.call(
        "SetCurrentProgramScene",
        { sceneUuid: selected.sceneUuid },
        attempt,
      ),
    check,
    "The production engine rejected the scene selection. Check that the scene is still available.",
    onAttempt,
    () => complete({ acknowledged: true }),
    onRejected,
    async () => {
      const current = await select();
      if (current.sceneUuid !== selected.sceneUuid)
        fail("The scene was replaced before selection. Refresh and try again.");
    },
  );
  return { acknowledged: true };
}
