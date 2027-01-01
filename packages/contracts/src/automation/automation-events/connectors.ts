import { defineFieldEvent, eventField } from "../automation-event-fields";
import { integrationConnectionFields } from "./shared-fields";

function connection<
  const F extends Record<string, ReturnType<typeof eventField>>,
>(
  source:
    | "streamlabs-desktop"
    | "joysticktv"
    | "vtube"
    | "meld"
    | "voicemod"
    | "speakerbot",
  event: string,
  label: string,
  fields: F,
) {
  return defineFieldEvent({
    source,
    event,
    visibility: "restricted",
    delivery: "durable",
    fields,
    presets: [
      {
        placement: { root: source, group: "events" },
        key: `${source}:${event}`,
        event,
        source,
        label,
      },
    ],
  });
}
const desktop = "streamlabs-desktop";
const joystick = "joysticktv";
const desktopFields = { connection_id: eventField("string", "Connection ID") };
const output = { ...desktopFields, state: eventField("string", "State") };
const channel = {
  account_id: eventField("string", "Channel ID"),
  event_id: eventField("string", "Event ID"),
  occurred_at: eventField("string", "Occurred at"),
};
const viewer = {
  ...channel,
  username: eventField("string", "Username"),
  viewer_id: eventField("string", "Viewer ID"),
  has_viewer_id: eventField("boolean", "Has provider viewer ID"),
  is_moderator: eventField("boolean", "Moderator"),
  is_subscriber: eventField("boolean", "Subscriber"),
  is_streamer: eventField("boolean", "Streamer"),
  is_bot: eventField("boolean", "Bot"),
  is_staff: eventField("boolean", "Staff"),
  is_host: eventField("boolean", "Host"),
};
const audienceCount = {
  ...channel,
  count: eventField("number", "Count"),
  has_previous: eventField("boolean", "Has previous count"),
  previous_count: eventField("number", "Previous count"),
  delta: eventField("number", "Change in count"),
};
const subscription = {
  ...viewer,
  months: eventField("number", "Months"),
  count: eventField("number", "Quantity"),
  tier: eventField("string", "Tier"),
};
const goal = {
  ...viewer,
  goal_id: eventField("string", "Goal ID"),
  milestone_id: eventField("string", "Milestone ID"),
  title: eventField("string", "Title"),
  amount: eventField("number", "Target"),
  current: eventField("number", "Progress"),
};
const subathon = { ...channel, expires_at: eventField("string", "Ends at") };
const tip = {
  ...viewer,
  amount: eventField("number", "Amount"),
  total_tipped: eventField("number", "Total tipped"),
  menu_id: eventField("string", "Menu ID"),
  item_id: eventField("string", "Item ID"),
  item_title: eventField("string", "Item title"),
  item_identity: eventField("string", "Item identity source"),
  item_amount: eventField("number", "Listed item amount"),
  item_position: eventField("number", "Item position"),
  item_cooldown: eventField("number", "Item cooldown"),
  item_active: eventField("boolean", "Item active"),
  item_single_use: eventField("boolean", "Single use item"),
  item_tokens: eventField("number", "Total tokens for this item"),
  viewer_tokens: eventField("number", "Viewer tokens for this item"),
  counter: eventField("number", "Item count"),
  viewer_counter: eventField("number", "Viewer item count"),
  counter_key: eventField("string", "Counter key"),
  counter_by: eventField("string", "Count by"),
};
export const connectorEvents = {
  "vtube:vtube.connected": connection(
    "vtube",
    "vtube.connected",
    "Connected",
    integrationConnectionFields,
  ),
  "vtube:vtube.disconnected": connection(
    "vtube",
    "vtube.disconnected",
    "Disconnected",
    integrationConnectionFields,
  ),
  "meld:meld.connected": connection(
    "meld",
    "meld.connected",
    "Connected",
    integrationConnectionFields,
  ),
  "meld:meld.disconnected": connection(
    "meld",
    "meld.disconnected",
    "Disconnected",
    integrationConnectionFields,
  ),
  "voicemod:voicemod.connected": connection(
    "voicemod",
    "voicemod.connected",
    "Connected",
    integrationConnectionFields,
  ),
  "voicemod:voicemod.disconnected": connection(
    "voicemod",
    "voicemod.disconnected",
    "Disconnected",
    integrationConnectionFields,
  ),
  "speakerbot:speakerbot.connected": connection(
    "speakerbot",
    "speakerbot.connected",
    "Connected",
    integrationConnectionFields,
  ),
  "speakerbot:speakerbot.disconnected": connection(
    "speakerbot",
    "speakerbot.disconnected",
    "Disconnected",
    integrationConnectionFields,
  ),
  "vtube:configuration": connection(
    "vtube",
    "configuration",
    "Avatar configuration changed",
    {
      ...desktopFields,
      model_id: eventField("string", "Model ID"),
      model_name: eventField("string", "Model name"),
      hotkeys_changed: eventField("boolean", "Hotkeys changed"),
    },
  ),
  "vtube:animation": connection("vtube", "animation", "Model animation", {
    ...desktopFields,
    model_id: eventField("string", "Model ID"),
    model_name: eventField("string", "Model name"),
    animation_name: eventField("string", "Animation name"),
    animation_event: eventField("string", "Animation event"),
    animation_data: eventField("string", "Animation data"),
    idle: eventField("boolean", "Idle"),
    time_seconds: eventField("number", "Time seconds"),
    length_seconds: eventField("number", "Length seconds"),
  }),
  "vtube:item": connection("vtube", "item", "Item event", {
    ...desktopFields,
    item_id: eventField("string", "Item ID"),
    item_file: eventField("string", "Item file"),
    item_event: eventField("string", "Item event"),
    position_x: eventField("number", "Position x"),
    position_y: eventField("number", "Position y"),
  }),
  "vtube:click": connection("vtube", "click", "Model clicked", {
    ...desktopFields,
    model_id: eventField("string", "Model ID"),
    model_name: eventField("string", "Model name"),
    mouse_button: eventField("number", "Mouse button"),
    position_x: eventField("number", "Position x"),
    position_y: eventField("number", "Position y"),
    mesh_count: eventField("number", "Mesh count"),
    top_mesh_id: eventField("string", "Top mesh ID"),
  }),
  "vtube:model": connection("vtube", "model", "Avatar changed", {
    ...desktopFields,
    model_id: eventField("string", "Model ID"),
    model_name: eventField("string", "Model name"),
    loaded: eventField("boolean", "Loaded"),
  }),
  "vtube:hotkey": connection("vtube", "hotkey", "Hotkey triggered", {
    ...desktopFields,
    model_id: eventField("string", "Model ID"),
    hotkey_id: eventField("string", "Hotkey ID"),
    hotkey_name: eventField("string", "Hotkey name"),
    by_api: eventField("boolean", "By api"),
  }),
  "vtube:expression": connection("vtube", "expression", "Expression changed", {
    ...desktopFields,
    model_id: eventField("string", "Model ID"),
    expression_file: eventField("string", "Expression file"),
    active: eventField("boolean", "Active"),
  }),
  "vtube:background": connection("vtube", "background", "Background changed", {
    ...desktopFields,
    background_name: eventField("string", "Background name"),
  }),
  "vtube:tracking": connection("vtube", "tracking", "Tracking changed", {
    ...desktopFields,
    face: eventField("boolean", "Face"),
    left_hand: eventField("boolean", "Left hand"),
    right_hand: eventField("boolean", "Right hand"),
  }),
  "meld:effect": connection("meld", "effect", "Layer effect changed", {
    ...desktopFields,
    scene_id: eventField("string", "Scene ID"),
    layer_id: eventField("string", "Layer ID"),
    effect_id: eventField("string", "Effect ID"),
    enabled: eventField("boolean", "Enabled"),
  }),
  "meld:monitor": connection("meld", "monitor", "Track monitoring changed", {
    ...desktopFields,
    scene_id: eventField("string", "Scene ID"),
    layer_id: eventField("string", "Layer ID"),
    track_id: eventField("string", "Track ID"),
    monitoring: eventField("boolean", "Monitoring"),
  }),
  "meld:scene": connection("meld", "scene", "Active scene changed", {
    ...desktopFields,
    scene_id: eventField("string", "Scene ID"),
    scene_name: eventField("string", "Scene name"),
  }),
  "meld:visibility": connection(
    "meld",
    "visibility",
    "Layer visibility changed",
    {
      ...desktopFields,
      scene_id: eventField("string", "Scene ID"),
      layer_id: eventField("string", "Layer ID"),
      visible: eventField("boolean", "Visible"),
    },
  ),
  "meld:mute": connection("meld", "mute", "Track mute changed", {
    ...desktopFields,
    scene_id: eventField("string", "Scene ID"),
    layer_id: eventField("string", "Layer ID"),
    track_id: eventField("string", "Track ID"),
    muted: eventField("boolean", "Muted"),
  }),
  "meld:streaming": connection("meld", "streaming", "Streaming state changed", {
    ...desktopFields,
    active: eventField("boolean", "Active"),
  }),
  "meld:recording": connection("meld", "recording", "Recording state changed", {
    ...desktopFields,
    active: eventField("boolean", "Active"),
  }),
  "voicemod:soundboard": connection(
    "voicemod",
    "soundboard",
    "Soundboard changed",
    {
      ...desktopFields,
      board_id: eventField("string", "Board ID"),
    },
  ),
  "voicemod:switch": connection("voicemod", "switch", "Audio switch changed", {
    ...desktopFields,
    audio_switch: eventField("string", "Audio switch"),
    active: eventField("boolean", "Active"),
  }),
  "voicemod:voice": connection("voicemod", "voice", "Voice changed", {
    ...desktopFields,
    voice_id: eventField("string", "Voice ID"),
  }),

  "streamlabs-desktop:streamlabs-desktop.connected": connection(
    desktop,
    "streamlabs-desktop.connected",
    "Connected",
    integrationConnectionFields,
  ),
  "streamlabs-desktop:streamlabs-desktop.disconnected": connection(
    desktop,
    "streamlabs-desktop.disconnected",
    "Disconnected",
    integrationConnectionFields,
  ),
  "streamlabs-desktop:scene": connection(
    desktop,
    "scene",
    "Active scene changed",
    {
      ...desktopFields,
      scene_id: eventField("string", "Scene ID"),
      scene_name: eventField("string", "Scene name"),
    },
  ),
  "streamlabs-desktop:streaming": connection(
    desktop,
    "streaming",
    "Streaming state changed",
    output,
  ),
  "streamlabs-desktop:recording": connection(
    desktop,
    "recording",
    "Recording state changed",
    output,
  ),
  "joysticktv:joysticktv.connected": connection(
    joystick,
    "joysticktv.connected",
    "Connected",
    integrationConnectionFields,
  ),
  "joysticktv:joysticktv.disconnected": connection(
    joystick,
    "joysticktv.disconnected",
    "Disconnected",
    integrationConnectionFields,
  ),
  "joysticktv:new_message": connection(
    joystick,
    "new_message",
    "Public chat message",
    {
      ...viewer,
      message: eventField("string", "Message"),
      highlight: eventField("boolean", "Highlighted"),
      nickname: eventField("string", "Nickname"),
    },
  ),
  "joysticktv:tipped": connection(joystick, "tipped", "Tip", tip),
  "joysticktv:resubscribed": connection(
    joystick,
    "resubscribed",
    "Resubscription",
    subscription,
  ),
  "joysticktv:gifted_subscriptions": connection(
    joystick,
    "gifted_subscriptions",
    "Gifted subscriptions",
    subscription,
  ),
  "joysticktv:viewer_count_updated": connection(
    joystick,
    "viewer_count_updated",
    "Viewer count changed",
    audienceCount,
  ),
  "joysticktv:follower_count_updated": connection(
    joystick,
    "follower_count_updated",
    "Follower count changed",
    audienceCount,
  ),
  "joysticktv:subscriber_count_updated": connection(
    joystick,
    "subscriber_count_updated",
    "Subscriber count changed",
    audienceCount,
  ),
  "joysticktv:tip_goal_increased": connection(
    joystick,
    "tip_goal_increased",
    "Tip goal increased",
    goal,
  ),
  "joysticktv:tip_goal_met": connection(
    joystick,
    "tip_goal_met",
    "Tip goal reached",
    goal,
  ),
  "joysticktv:milestone_completed": connection(
    joystick,
    "milestone_completed",
    "Milestone reached",
    goal,
  ),
  "joysticktv:subathon_started": connection(
    joystick,
    "subathon_started",
    "Subathon started",
    subathon,
  ),
  "joysticktv:subathon_extended": connection(
    joystick,
    "subathon_extended",
    "Subathon extended",
    subathon,
  ),
  "joysticktv:subathon_ended": connection(
    joystick,
    "subathon_ended",
    "Subathon ended",
    subathon,
  ),
  "joysticktv:tip_menu_item_tipped": connection(
    joystick,
    "tip_menu_item_tipped",
    "Tip menu item tipped",
    tip,
  ),
  "joysticktv:followed": connection(joystick, "followed", "Follow", viewer),
  "joysticktv:subscribed": connection(
    joystick,
    "subscribed",
    "Subscription",
    subscription,
  ),
  "joysticktv:enter_stream": connection(
    joystick,
    "enter_stream",
    "Viewer joined",
    viewer,
  ),
  "joysticktv:leave_stream": connection(
    joystick,
    "leave_stream",
    "Viewer left",
    viewer,
  ),
  "joysticktv:wheel_spin_claimed": connection(
    joystick,
    "wheel_spin_claimed",
    "Wheel spin claimed",
    {
      ...viewer,
      wheel_id: eventField("string", "Wheel ID"),
      prize: eventField("string", "Prize"),
    },
  ),
  "joysticktv:stream_started": connection(
    joystick,
    "stream_started",
    "Stream started",
    channel,
  ),
  "joysticktv:stream_ending": connection(
    joystick,
    "stream_ending",
    "Stream ending",
    channel,
  ),
};
