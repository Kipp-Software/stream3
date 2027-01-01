import type { AutomationRuntimeFields } from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import { RequestError } from "@stream3/workflows/errors";
import { flag, id, invalid, list, object, text } from "./connector-values.ts";
import {
  page,
  stale,
  type Channel,
  type StudioClient,
  type Packet,
} from "./studio-channel.ts";

// The API reuses toggle events as read results. A read must not trigger a
// workflow, and an unrelated manual change cannot acknowledge a write.
const switches = {
  voice: { get: "getVoiceChangerStatus", toggle: "toggleVoiceChanger" },
  monitor: { get: "getHearMyselfStatus", toggle: "toggleHearMyVoice" },
  microphone: { get: "getMuteMicStatus", toggle: "toggleMuteMic" },
  background: { get: "getBackgroundEffectStatus", toggle: "toggleBackground" },
  soundboard: { get: "getMuteMemeForMeStatus", toggle: "toggleMuteMemeForMe" },
};
type Switch = keyof typeof switches;
const voiceModes = {
  all: "AllVoices",
  favorites: "FavoriteVoices",
  free: "FreeVoices",
  custom: "CustomVoices",
};
const replyId = (packet: Packet) =>
  packet.actionId ?? packet.actionID ?? packet.id;
const kind = (packet: Packet) =>
  packet.actionType ?? packet.action ?? packet.type;
const body = (packet: Packet) => object(packet.actionObject ?? packet.payload);
function switchValue(
  p: Packet,
): { audioSwitch: Switch; active: boolean } | undefined {
  const action = kind(p);
  switch (action) {
    case "voiceChangerEnabledEvent":
    case "voiceChangerDisabledEvent": {
      // Manual changes can carry an explicit value. Command replies use
      // the event name with an empty actionObject.
      const value = object(p.actionObject ?? p.payload ?? {}).value;
      return {
        audioSwitch: "voice",
        active:
          value === undefined
            ? action === "voiceChangerEnabledEvent"
            : flag(value),
      };
    }
    case "hearMySelfEnabledEvent":
      return { audioSwitch: "monitor", active: true };
    case "hearMySelfDisabledEvent":
      return { audioSwitch: "monitor", active: false };
    case "toggleMute":
      return { audioSwitch: "microphone", active: flag(body(p).value) };
  }
  for (const key of Object.keys(switches) as Switch[])
    if (action === switches[key].toggle)
      return { audioSwitch: key, active: flag(body(p).value) };
  return undefined;
}
function available(raw: unknown) {
  return list(raw)
    .map(object)
    .filter((item) => flag(item.enabled ?? item.Enabled));
}
function selection(item: Packet) {
  return {
    id: id(item.id ?? item.Id),
    name: text(item.name ?? item.Name),
    active: true,
  };
}
export function voicemodClient(
  { exchange, submit, emit }: Channel,
  clientKey: string,
): StudioClient {
  let revision = 0;
  const changes = new Map<Switch, number>();
  let reading: string | undefined;
  async function request(
    action: string,
    payload: Packet = {},
    expect = action,
    write = false,
  ) {
    const key = randomUUID();
    const current = action === "getCurrentVoice";
    if (current) reading = key;
    try {
      const packet = await exchange(
        { id: key, action, payload },
        (p) =>
          (kind(p) === expect &&
            (replyId(p) === key || (!write && replyId(p) == null))) ||
          (current && kind(p) === "voiceChangedEvent" && replyId(p) === key),
        write,
      );
      return body(packet);
    } finally {
      reading = undefined;
    }
  }
  async function updateSwitch(audioSwitch: Switch, write = false) {
    const { get, toggle } = switches[audioSwitch];
    const key = randomUUID();
    if (!write) reading = key;
    try {
      const packet = await exchange(
        { id: key, action: write ? toggle : get, payload: {} },
        (p) =>
          replyId(p) === key && switchValue(p)?.audioSwitch === audioSwitch,
        write,
      );
      return switchValue(packet)!.active;
    } finally {
      reading = undefined;
    }
  }
  async function unconfirmed(action: string, payload: Packet = {}) {
    await submit({ action, payload, id: randomUUID() });
    return { submitted: true, confirmed: false };
  }
  return {
    async start() {
      const response = await request("registerClient", { clientKey });
      if (object(response.status).code !== 200)
        throw new RequestError(
          "Check your Voicemod Control API client key.",
          401,
        );
    },
    receive(packet) {
      if (reading !== undefined && reading === replyId(packet)) return;
      switch (kind(packet)) {
        case "voiceChangedEvent":
          revision++;
          return emit("voice", { voice_id: id(body(packet).voiceID) });
        case "getActiveSoundboardProfile":
          return emit("soundboard", { board_id: id(body(packet).profileId) });
      }
      const change = switchValue(packet);
      if (change) {
        const { audioSwitch, active } = change;
        changes.set(audioSwitch, (changes.get(audioSwitch) ?? 0) + 1);
        emit("switch", { audio_switch: audioSwitch, active });
      }
    },
    async execute(op): Promise<AutomationRuntimeFields> {
      switch (op.type) {
        case "voicemod-current":
          return { voiceId: id((await request("getCurrentVoice")).voiceID) };
        case "voicemod-switch":
        case "voicemod-switch-state": {
          const { audioSwitch } = op;
          const epoch = changes.get(audioSwitch);
          const previousActive = await updateSwitch(audioSwitch);
          if (changes.get(audioSwitch) !== epoch) stale();
          if (op.type === "voicemod-switch") return { active: previousActive };
          if (
            op.expectedActive !== undefined &&
            previousActive !== op.expectedActive
          )
            stale();
          const active =
            op.state === "toggle" ? !previousActive : op.state === "on";
          const changed = active !== previousActive;
          if (changed) {
            const observed = await updateSwitch(audioSwitch, true);
            if (observed !== active) invalid();
            const version = changes.get(audioSwitch);
            if (
              (await updateSwitch(audioSwitch)) !== active ||
              changes.get(audioSwitch) !== version
            )
              invalid();
          }
          return { active, previousActive, changed };
        }
        case "voicemod-censor":
          return unconfirmed("setBeepSound", {
            badLanguage: op.active ? 1 : 0,
          });
        case "voicemod-stop":
          return unconfirmed("stopAllMemeSounds");
        case "voicemod-boards":
        case "voicemod-sounds":
        case "voicemod-play": {
          const boards = available(
            (await request("getAllSoundboard")).soundboards,
          );
          if (op.type === "voicemod-boards")
            return page(boards.map(selection), op);
          const board = boards.filter((b) => selection(b).id === op.boardId);
          if (board.length !== 1) return stale();
          const sounds = available(board[0]!.sounds).map(selection);
          if (op.type === "voicemod-sounds") return page(sounds, op);
          if (sounds.filter((s) => s.id === op.soundId).length !== 1)
            return stale();
          return unconfirmed("playMeme", {
            FileName: op.soundId,
            IsKeyDown: true,
          });
        }
        case "voicemod-voice":
        case "voicemod-voices":
        case "voicemod-random": {
          const epoch = revision;
          const d = await request("getVoices");
          const previousVoiceId = id(d.currentVoice);
          const voices = list(d.voices)
            .map(object)
            .filter((v) => flag(v.enabled))
            .map((v) => ({
              id: id(v.id),
              name: text(v.friendlyName),
              active: v.id === previousVoiceId,
            }));
          if (op.type === "voicemod-voices") return page(voices, op);
          if (
            epoch !== revision ||
            (op.expectedVoiceId && previousVoiceId !== op.expectedVoiceId)
          )
            return stale();
          if (op.type === "voicemod-random") {
            const result = await request(
              "selectRandomVoice",
              { mode: voiceModes[op.voicePool] },
              "voiceChangedEvent",
              true,
            );
            return { previousVoiceId, voiceId: id(result.voiceID) };
          }
          const { voiceId } = op;
          if (voiceId !== "nofx" && !voices.some((v) => v.id === voiceId))
            return stale();
          if (voiceId !== previousVoiceId) {
            const result = await request(
              "loadVoice",
              { voiceID: voiceId },
              "voiceChangedEvent",
              true,
            );
            if (result.voiceID !== voiceId) invalid();
          }
          return { previousVoiceId, voiceId };
        }
        default:
          return stale();
      }
    },
  };
}
