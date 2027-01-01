import {
  portraitSetupProblem,
  verticalSizes,
  type BroadcastSetup,
  type Destination,
  type FeedProfile,
  type MultistreamConfig,
  type BroadcastFeed,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export type BroadcastPlan =
  | { mode: "twitch"; primary: Destination; profiles: FeedProfile[] }
  | { mode: "bridge"; primary: null; profiles: FeedProfile[] };
/** Apply platform intake limits here. The engine negotiates video tracks with Twitch. */
export function planBroadcast(
  destinations: readonly Destination[],
  setup: BroadcastSetup,
  config: MultistreamConfig,
  topology?: { primaryId: string | null },
): BroadcastPlan {
  if (
    !setup.available ||
    !setup.profileKnown ||
    !setup.size ||
    !setup.fps ||
    !setup.bitrate
  )
    throw new RequestError(
      setup.message ||
        "The production engine is unavailable. Check broadcast setup.",
    );
  const twitch = destinations.find(
    (d) =>
      d.provider === "twitch" && (d.feed === "program" || d.feed === "dual"),
  );
  if (
    topology &&
    twitch &&
    (setup.enhanced || twitch.feed === "dual") &&
    twitch.id !== topology.primaryId
  )
    throw new RequestError(
      "End the session and start again to include Enhanced Broadcasting.",
    );
  const primary = topology
    ? (destinations.find((d) => d.id === topology.primaryId) ?? null)
    : twitch && (setup.enhanced || twitch.feed === "dual")
      ? twitch
      : null;
  if (
    primary &&
    destinations.filter((d) => d.provider === "twitch").length !== 1
  )
    throw new RequestError(
      "Enhanced Broadcasting requires one Twitch destination. Disable the other Twitch destinations.",
    );
  for (const d of destinations) {
    if (
      d.feed === "dual" &&
      d.provider !== "twitch" &&
      d.provider !== "youtube"
    )
      throw new RequestError(
        `${d.name}: this platform does not have a supported paired landscape/portrait integration.`,
      );
    if (
      d.feed === "dual" &&
      d.provider === "youtube" &&
      (d.kind !== "account" || !d.youtube?.studio)
    )
      throw new RequestError(
        "Connect YouTube and pair its landscape and portrait streams in YouTube Studio first.",
      );
    if (d.provider === "kick" && d.feed === "vertical") {
      const size = verticalSizes[config.vertical.size];
      if (
        size.width > 1920 ||
        size.height > 1080 ||
        config.vertical.bitrate > 8000
      )
        throw new RequestError(
          "Kick's portrait crop must fit 1920 × 1080 and 8 Mbps. Use the 360p crop preset or choose Portrait · Canvas for automatic sizing.",
        );
    }
  }
  const portrait = destinations.some(
    (d) => d.feed === "portrait" || d.feed === "dual",
  );
  if (portrait) {
    const problem = portraitSetupProblem(setup, primary?.feed === "dual");
    if (problem) throw new RequestError(problem);
  }
  if (
    setup.audio.channels !== 2 ||
    ![44100, 48000].includes(setup.audio.sampleRate)
  )
    throw new RequestError(
      "The production engine requires stereo audio at 44.1 or 48 kHz. Restart stream3 while idle.",
    );
  if (!setup.mainLandscape)
    throw new RequestError("Choose a landscape video size in Output settings.");
  const landscape = verticalSizes[setup.size];
  const profiles = new Map<FeedProfile["feed"], FeedProfile>();
  for (const d of destinations) {
    if (d === primary) continue;
    for (const feed of destinationFeeds(d)) {
      const source = feed === "vertical" ? "program" : feed;
      const existing = profiles.get(source);
      const height =
        source === "program"
          ? landscape.width
          : d.provider === "kick"
            ? 1080
            : landscape.height;
      profiles.set(source, {
        feed: source,
        maxWidth: source === "program" ? landscape.height : landscape.width,
        maxHeight: Math.min(existing?.maxHeight ?? height, height),
        maxFps: setup.fps,
        bitrate: setup.bitrate,
      });
    }
  }
  return primary
    ? { mode: "twitch", primary, profiles: [...profiles.values()] }
    : { mode: "bridge", primary: null, profiles: [...profiles.values()] };
}
export function destinationFeeds(destination: Destination): BroadcastFeed[] {
  return destination.feed === "dual"
    ? ["program", "portrait"]
    : [destination.feed];
}
// '~' is excluded from user destination IDs, making paired output IDs collision-free.
export const routeId = (destination: Destination, feed: BroadcastFeed) =>
  destination.feed === "dual" && feed === "portrait"
    ? `${destination.id}~portrait`
    : destination.id;
