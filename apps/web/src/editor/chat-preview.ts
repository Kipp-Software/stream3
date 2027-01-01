import type { ChatBadge, ChatFragment, ChatMessage } from "@stream3/contracts";

const asset = (_name: string) => "/media/stream3.png";
export const previewEmotes: ChatFragment[] = [
  "PogChamp",
  "TwitchUnity",
  "HeyGuys",
  "PJSalt",
  "LUL",
  "Kappa",
  "DinoDance",
  "TwitchConHYPE",
].map((text) => {
  const animated = text === "DinoDance" || text === "TwitchConHYPE";
  const staticImage = asset(`${text}.png`);
  return {
    text,
    image: animated ? asset(`${text}-animated.gif`) : staticImage,
    staticImage,
    animated,
  };
});
const colors = [
  "#FF7F50",
  "#9ACD32",
  "#00CED1",
  "#FF69B4",
  "#B19CFF",
  "#5DADE2",
  "#FFB347",
  "#E6A8FF",
];
const firstNames = [
  "Cozy",
  "Pixel",
  "Moon",
  "Star",
  "Cloud",
  "Sleepy",
  "Neon",
  "Tiny",
  "Lucky",
  "Mint",
  "Velvet",
  "Nova",
  "Lunar",
  "Rain",
  "Sunny",
  "Retro",
  "Fuzzy",
  "Quiet",
];
const lastNames = [
  "Fox",
  "Cat",
  "Bean",
  "Panda",
  "Toast",
  "Knight",
  "Comet",
  "Bunny",
  "Pal",
  "Mochi",
  "Otter",
  "Dragon",
  "Waffle",
  "Ghost",
  "Raven",
  "Spark",
];
const reactions = [
  "lol",
  "LMAO",
  "wait WHAT",
  "no way",
  "chat 😭",
  "so true",
  "REAL",
  "we are so back",
  "LET'S GOOO",
  "you got this!!",
  "that timing",
  "I was here",
  "one more!",
  "same honestly",
  "this is so cozy",
  "hi chat",
  "good evening everyone",
  "the music is so good",
  "I'm crying",
  "absolutely",
  "not again 😂",
  "10/10",
  "that was clean",
  "let them cook",
  "THE LORE",
  "this is my favorite part",
  "ok that got me",
  "we believe",
  "headpats for everyone",
  "just vibing",
  "worth the wait",
  "what did I miss?",
  "BRB snacks",
  "!song",
  "!uptime",
  "!lurk",
  "first time here, hello!",
  "gg",
  "that's actually wild",
];
const longMessages = [
  "I had this on in the background while making dinner and had to come back to see what everyone was laughing about",
  "The way chat all reacted at exactly the same time made that so much better. I love hanging out here after a long day",
  "I was just about to say the same thing! The timing on that was unreal and now I need to watch the clip again",
  "Just got home and caught the end of that. Can someone tell me what happened before the music started?",
  "This is why I keep coming back to these streams, even the quiet parts turn into something completely unexpected",
];
const botMessages = [
  "Remember to be kind to each other and enjoy the stream!",
  "Missed a moment? Check the clips after the stream.",
  "Take a stretch break and grab some water 💧",
];
const waveText = [
  "LET'S GOOO",
  "YOU GOT THIS",
  "one more!!",
  "WE BELIEVE",
  "I WAS HERE",
];
type Viewer = { id: string; name: string; color?: string; badges: ChatBadge[] };
type Mood = "quiet" | "normal" | "hype";
let session = 0;

/** Fictional Twitch activity using bundled Twitch artwork, without a channel connection. */
export class ChatPreviewGenerator {
  private messages: ChatMessage[] = [];
  private sequence = 0;
  private readonly session = ++session;
  private readonly viewers: Viewer[];
  private mood: Mood = "normal";
  private moodUntil = 0;
  private wave = previewEmotes[0];
  private waveCaption = waveText[0];
  constructor(private readonly random: () => number = Math.random) {
    this.viewers = Array.from({ length: 80 }, (_, index) => {
      const subscriber = this.random() < 0.82;
      const badges: ChatBadge[] = [];
      const role = this.random();
      if (role < 0.025)
        badges.push(this.badge("Moderator", "moderator", "moderator"));
      else if (role < 0.065) badges.push(this.badge("VIP", "vip", "vip"));
      if (subscriber) {
        const months = this.pick([1, 3, 6, 12, 24, 36, 48]);
        badges.push(
          this.badge(
            `Subscriber | ${months} ${months === 1 ? "month" : "months"}`,
            "subscriber",
            `subscriber-${months >= 12 ? 12 : months >= 6 ? 6 : months >= 3 ? 3 : 1}`,
          ),
        );
      }
      if (this.random() < 0.32)
        badges.push(this.badge("Gift supporter", "sub-gifter", "gift"));
      else if (this.random() < 0.08)
        badges.push(this.badge("Cheer supporter", "bits", "bits"));
      else if (this.random() < 0.4)
        badges.push(
          this.badge("GlitchCon 2020", "glitchcon2020", "glitchcon2020"),
        );
      const base = `${this.pick(firstNames)}${this.pick(lastNames)}`;
      return {
        id: `viewer-${index}`,
        name:
          index === 7
            ? "もちもち_Mochi"
            : index === 19
              ? "Luna_星"
              : `${base}${index % 3 === 0 ? "_" : ""}${index + 1}`,
        color: this.random() < 0.06 ? undefined : this.pick(colors),
        badges: badges.slice(0, 3),
      };
    });
  }
  private pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.random() * items.length)];
  }
  private integer(min: number, max: number) {
    return min + Math.floor(this.random() * (max - min + 1));
  }
  private badge(label: string, kind: string, artwork: string): ChatBadge {
    return { label, kind, image: asset(`badge-${artwork}.png`) };
  }
  private emote(emote = this.pick(previewEmotes)): ChatFragment {
    return { ...emote };
  }
  private repeatedEmotes(
    count: number,
    emote = this.pick(previewEmotes),
  ): ChatFragment[] {
    return Array.from({ length: count }, () => this.emote(emote)).flatMap(
      (fragment, index) => (index ? [{ text: " " }, fragment] : [fragment]),
    );
  }
  private message(time: number): ChatMessage {
    let viewer = this.pick(this.viewers);
    const roll = this.random();
    let fragments: ChatFragment[];
    if (roll < 0.01) {
      viewer = {
        id: "bot",
        name: "StreamHelper",
        color: "#5DADE2",
        badges: [this.badge("Moderator", "moderator", "moderator")],
      };
      fragments = [{ text: this.pick(botMessages) }];
    } else if (roll < 0.022) {
      viewer =
        this.pick(
          this.viewers.filter((viewer) =>
            viewer.badges.some(
              (badge) => badge.kind === "bits" || badge.kind === "sub-gifter",
            ),
          ),
        ) ?? viewer;
      fragments = [
        { text: `Cheer${this.pick([100, 500, 1000])} ` },
        this.emote(previewEmotes[0]),
        { text: " thanks for the stream!" },
      ];
    } else if (roll < 0.035) {
      viewer =
        this.pick(
          this.viewers.filter((viewer) =>
            viewer.badges.some((badge) => badge.kind === "subscriber"),
          ),
        ) ?? viewer;
      fragments = [
        { text: "another month with this community 💜 " },
        this.emote(previewEmotes[1]),
      ];
    } else if (roll < 0.06) {
      fragments = [
        {
          text: `@${this.pick(this.viewers).name} ${this.pick(["same here!", "welcome in 💜", "I think so", "check the clips", "you saw it too?", "that's what I meant 😂"])}`,
        },
      ];
    } else if (roll < 0.11) {
      fragments = [{ text: this.pick(longMessages) }];
    } else if (this.mood === "hype" && roll < 0.8) {
      fragments =
        this.random() < 0.35 ? [{ text: `${this.waveCaption} ` }] : [];
      fragments.push(...this.repeatedEmotes(this.integer(2, 8), this.wave));
    } else if (roll < 0.42) {
      fragments = this.repeatedEmotes(
        this.integer(1, this.random() < 0.12 ? 10 : 4),
      );
    } else if (roll < 0.69) {
      fragments = [
        { text: `${this.pick(reactions)} ` },
        ...this.repeatedEmotes(this.integer(1, 3)),
      ];
    } else {
      fragments = [{ text: this.pick(reactions) }];
    }
    return {
      id: `simulated:${this.session}:${++this.sequence}`,
      platform: "twitch",
      channelId: "simulated",
      authorId: viewer.id,
      author: viewer.name,
      color: viewer.color,
      badges: viewer.badges,
      fragments,
      timestamp: time,
      receivedAt: time,
    };
  }
  start(now: number) {
    // Fill a useful preview immediately, with real relative ages for lifetime controls.
    this.messages = Array.from({ length: 18 }, (_, index) =>
      this.message(now - (17 - index) * 450),
    );
    this.moodUntil = now + this.integer(6000, 12000);
    return [...this.messages];
  }
  next(now: number) {
    if (now >= this.moodUntil) {
      const roll = this.random();
      this.mood = roll < 0.2 ? "quiet" : roll < 0.88 ? "normal" : "hype";
      this.moodUntil = now + this.integer(6000, 14000);
      this.wave = this.pick(previewEmotes);
      this.waveCaption = this.pick(waveText);
    }
    const count =
      this.mood === "hype"
        ? this.integer(1, 3)
        : this.random() < 0.12
          ? this.integer(2, 3)
          : 1;
    this.messages = [
      ...this.messages,
      ...Array.from({ length: count }, () => this.message(now)),
    ].slice(-200);
    const delay =
      this.mood === "quiet"
        ? this.integer(800, 1800)
        : this.mood === "hype"
          ? this.integer(100, 240)
          : this.integer(350, 650);
    return { messages: [...this.messages], delay };
  }
}

export type PreviewScheduler = {
  now(): number;
  schedule(callback: () => void, delay: number): () => void;
};
const scheduler: PreviewScheduler = {
  now: Date.now,
  schedule(callback, delay) {
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  },
};
/** Exactly one cancellable timer; paused or unmounted editors cannot accumulate activity. */
export function startChatPreview(
  emit: (messages: ChatMessage[]) => void,
  clock: PreviewScheduler = scheduler,
  random: () => number = Math.random,
) {
  const generator = new ChatPreviewGenerator(random);
  let stopped = false;
  let cancel = () => {};
  emit(generator.start(clock.now()));
  const tick = () => {
    if (stopped) return;
    const next = generator.next(clock.now());
    emit(next.messages);
    cancel = clock.schedule(tick, next.delay);
  };
  cancel = clock.schedule(tick, 450);
  return () => {
    stopped = true;
    cancel();
  };
}
