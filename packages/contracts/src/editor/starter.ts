import { defaultChatSettings } from "../integrations/chat";
import { layer, type Overlay } from "./overlay";

export const blankOverlay = (): Overlay => ({
  id: "main",
  name: "Untitled",
  width: 1920,
  height: 1080,
  background: "transparent",
  layers: [],
});

const lime = "#b6ee69";
const paper = "#f5f4ed";
const rightColumn = { x: 1452, width: 468 };

export const starterOverlayName = "Gameplay";

export const starterOverlay = (): Overlay => ({
  ...blankOverlay(),
  name: starterOverlayName,
  groups: [
    { id: "facecam", name: "Facecam", visible: true, locked: false },
    {
      id: "follower-goal",
      name: "Follower goal",
      visible: true,
      locked: false,
    },
  ],
  layers: [
    layer("chat", {
      kind: "chat",
      name: "Live chat",
      ...rightColumn,
      y: 724,
      height: 356,
      fontSize: 24,
      color: paper,
      fill: "#18181ba6",
      chat: {
        ...defaultChatSettings(),
        maxMessages: 18,
        lifetimeSeconds: 30,
        padding: 16,
      },
    }),
    layer("camera-trim", {
      groupId: "facecam",
      kind: "image",
      name: "Camera surround",
      ...rightColumn,
      y: 48,
      height: 320,
      fill: "transparent",
      source: "/media/stream3-camera.png",
    }),
    // The frame's 3 px stroke leaves a transparent 448 × 252 window for OBS.
    layer("camera", {
      groupId: "facecam",
      kind: "frame",
      name: "Camera frame",
      x: rightColumn.x + 7,
      y: 55,
      width: 454,
      height: 258,
      fill: "transparent",
      color: lime,
    }),
    layer("wordmark", {
      groupId: "facecam",
      kind: "image",
      name: "Channel logo",
      x: rightColumn.x + 161,
      y: 325,
      width: 146,
      height: 32,
      fill: "transparent",
      source: "/media/stream3.png",
    }),
    layer("goal-plate", {
      groupId: "follower-goal",
      kind: "image",
      name: "Goal background",
      x: 52,
      y: 948,
      width: 588,
      height: 84,
      fill: "transparent",
      source: "/media/stream3-goal.png",
    }),
    layer("title", {
      groupId: "follower-goal",
      kind: "text",
      name: "Goal label",
      x: 164,
      y: 966,
      width: 176,
      height: 48,
      text: "Follower goal",
      fontSize: 26,
      color: paper,
      fill: "transparent",
    }),
    layer("goal-count", {
      groupId: "follower-goal",
      kind: "progress",
      name: "Followers",
      x: 347,
      y: 964,
      width: 235,
      height: 52,
      fontSize: 22,
      text: "{current} / {target}",
      binding: { expression: "followers", target: 100 },
      fill: "#303c31",
      color: lime,
      radius: 26,
    }),
    layer("alert", {
      kind: "alert",
      name: "Live alerts",
      x: 640,
      y: 48,
      width: 640,
      height: 80,
      text: "{name}  ·  {detail}",
      fontSize: 27,
      fill: "transparent",
      color: "#ffffff",
      captionShadow: true,
      radius: 16,
      animation: "slide",
    }),
  ],
});
