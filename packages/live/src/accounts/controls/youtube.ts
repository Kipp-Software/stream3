import {
  youtubeArchive,
  uncertain,
  type ChapterRequest,
  type ArchiveCommit,
} from "../youtube-archive.ts";
import {
  type YoutubeChatSendPlan,
  type YoutubeBroadcastUpdatePlan,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import {
  YoutubeMetadataError,
  youtubeMetadataFailure,
  type YoutubeMetadataDispatch,
} from "../youtube-metadata.ts";
import {
  updateYoutubeBroadcast,
  type YoutubeBroadcastUpdate,
} from "../stream-settings.ts";
import { executeYoutubePoll } from "../youtube-polls.ts";
import {
  executeYoutubeMessage,
  resolveYoutubeMessageTarget,
  prepareYoutubeMessage,
  youtubeChatWriteFailure,
  YoutubeChatWriteError,
  type YoutubeChatWrite,
  type YoutubeChatDispatch,
} from "../youtube-chat-write.ts";
import {
  executeYoutubeModeration,
  youtubeModerationFailure,
  YoutubeModerationError,
  type YoutubeModeration,
  youtubeModerationExecution,
} from "../youtube-moderation.ts";
import type {
  AccountAccess,
  AccountView,
  AccountRequestObserver,
} from "./authority.ts";
export class YoutubeControls {
  constructor(
    private readonly dependencies: {
      access: AccountAccess;
      account: (provider: "youtube" | "youtube-bot") => AccountView;
    },
  ) {}
  private youtubeChatPending = 0;
  async chatWrite(
    operation: YoutubeChatWrite,
    signal?: AbortSignal,
    prepare?: (plan: YoutubeChatSendPlan) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    if (this.youtubeChatPending >= 16)
      throw new YoutubeChatWriteError(
        "failure",
        "Too many YouTube chat or poll changes are pending. Wait before trying again.",
      );
    this.youtubeChatPending++;
    const saved = structuredClone(operation);
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const owner = this.dependencies.account("youtube");
    const chatId = owner.chatId,
      videoId = owner.videoId;
    const bot = this.dependencies.account("youtube-bot");
    const scopes = [
      "https://www.googleapis.com/auth/youtube",
      "https://www.googleapis.com/auth/youtube.force-ssl",
    ] as const;
    const botId =
      saved.type === "send" &&
      saved.youtubeSender === "bot" &&
      bot.lifecycle === "open" &&
      bot.connection.status === "connected" &&
      scopes.some((scope) => bot.authorization.session?.scopes.includes(scope))
        ? bot.authorization.session?.accountId
        : undefined;
    const botGeneration = bot.generation;
    const current = () =>
      ((saved.type === "send" && saved.youtubeBroadcastId !== undefined) ||
        (owner.chatId === chatId && owner.videoId === videoId)) &&
      (botId === undefined ||
        (bot.lifecycle === "open" &&
          bot.generation === botGeneration &&
          bot.connection.status === "connected" &&
          bot.authorization.session?.accountId === botId &&
          scopes.some((scope) =>
            bot.authorization.session?.scopes.includes(scope),
          )));
    let state: YoutubeChatDispatch = { phase: "idle" };
    let sender: "user" | "bot" = "user",
      fallbackUsed = false;
    const readState = () => state;
    const observer: AccountRequestObserver = {
      matches: (href, init) => {
        const target = new URL(href);
        return (
          init.method === "POST" &&
          target.origin === "https://www.googleapis.com" &&
          target.pathname ===
            (saved.type === "poll-end"
              ? "/youtube/v3/liveChat/messages/transition"
              : "/youtube/v3/liveChat/messages")
        );
      },
      dispatch: () => {
        state = { phase: "dispatched" };
      },
      response: (status) => {
        state = { phase: "response", status };
      },
    };
    const work = this.dependencies.access(
      "youtube",
      async (account, request, check) => {
        if (saved.type !== "send")
          return executeYoutubePoll(account, saved, chatId, request);
        const target = await resolveYoutubeMessageTarget(
          account.accountId!,
          saved.youtubeBroadcastId,
          { broadcastId: videoId, chatId },
          request,
        );
        const plan = prepareYoutubeMessage(
          saved,
          account.accountId!,
          target,
          botId,
        );
        const execute = async (
          botAccount?: AccountConnection,
          requestBot?: Parameters<typeof executeYoutubeMessage>[3],
          botCheck?: () => void,
        ) => {
          check();
          botCheck?.();
          await prepare?.(plan);
          check();
          botCheck?.();
          sender =
            plan.sender === "bot" && botAccount && requestBot ? "bot" : "user";
          fallbackUsed = plan.sender === "bot" && sender === "user";
          try {
            const result = await executeYoutubeMessage(
              sender === "bot" ? botAccount! : account,
              target.chatId,
              plan.text,
              sender === "bot" ? requestBot! : request,
            );
            return { ...result, sender, fallback_used: fallbackUsed };
          } catch (error) {
            const observed = readState();
            if (
              sender !== "bot" ||
              !plan.fallback ||
              observed.phase !== "response" ||
              observed.status !== 403
            )
              throw error;
            check();
            botCheck?.();
            sender = "user";
            fallbackUsed = true;
            state = { phase: "idle" };
            return {
              ...(await executeYoutubeMessage(
                account,
                target.chatId,
                plan.text,
                request,
              )),
              sender,
              fallback_used: true,
            };
          }
        };
        return botId === undefined
          ? execute()
          : this.dependencies.access(
              "youtube-bot",
              (botAccount, requestBot, botCheck) =>
                execute(botAccount, requestBot, botCheck),
              {
                signal: controller.signal,
                observer,
                retainRefresh: true,
                requiredScopes: scopes,
                capturedCurrent: current,
              },
            );
      },
      {
        signal: controller.signal,
        observer,
        retainRefresh: true,
        requiredScopes: scopes,
        capturedCurrent: current,
      },
    );
    // Capacity follows the actual transport and refresh after a caller deadline
    void work.then(
      () => {
        this.youtubeChatPending--;
      },
      () => {
        this.youtubeChatPending--;
      },
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error(
          "YouTube chat or poll change did not finish within 20 seconds.",
        );
        controller.abort(error);
        reject(error);
      }, 20000);
    });
    try {
      return await Promise.race([work, deadline]);
    } catch (error) {
      const result = youtubeChatWriteFailure(saved, readState(), error);
      return saved.type === "send"
        ? { ...result, sender, fallback_used: fallbackUsed }
        : result;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  private youtubeModerationPending = 0;
  async moderation(operation: YoutubeModeration, signal?: AbortSignal) {
    if (this.youtubeModerationPending >= 16)
      throw new YoutubeModerationError(
        "failure",
        "Too many YouTube moderation requests are pending. Wait before trying again.",
      );
    this.youtubeModerationPending++;
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const execution = youtubeModerationExecution();
    const owner = this.dependencies.account("youtube");
    const chatId = owner.chatId;
    const videoId = owner.videoId;
    const work = this.dependencies.access(
      "youtube",
      (account, request, check) =>
        executeYoutubeModeration(account, operation, chatId, request, {
          selectedBroadcastId: videoId,
          execution,
          check,
        }),
      {
        signal: controller.signal,
        observer: {
          matches: (url, init) =>
            init.method === "POST" &&
            new URL(url).pathname === "/youtube/v3/liveChat/bans",
          dispatch: () => {
            execution.targets[execution.current].state = {
              phase: "dispatched",
            };
          },
          response: (status) => {
            execution.targets[execution.current].state = {
              phase: "response",
              status,
            };
          },
        },
        retainRefresh: true,
        requiredScopes: [
          "https://www.googleapis.com/auth/youtube",
          "https://www.googleapis.com/auth/youtube.force-ssl",
        ],
        capturedCurrent: () =>
          owner.chatId === chatId && owner.videoId === videoId,
      },
    );
    // Capacity remains reserved until the transport settles
    void work.then(
      () => {
        this.youtubeModerationPending--;
      },
      () => {
        this.youtubeModerationPending--;
      },
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error(
          "YouTube moderation did not finish within 20 seconds.",
        );
        controller.abort(error);
        reject(error);
      }, 20000);
    });
    try {
      return await Promise.race([work, deadline]);
    } catch (error) {
      return youtubeModerationFailure(operation, execution, error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  private youtubeMetadataPending = false;
  async updateBroadcast(
    input: YoutubeBroadcastUpdate,
    signal?: AbortSignal,
    prepare?: (plan: YoutubeBroadcastUpdatePlan) => Promise<void>,
  ) {
    if (!prepare)
      throw new YoutubeMetadataError(
        "failure",
        "Prepare this change before editing a broadcast.",
      );
    const operation = structuredClone(input);
    const owner = this.dependencies.account("youtube");
    const generation = owner.generation;
    return this.metadata<AutomationPlatformResult>(
      (deadline, metadataOutcome) =>
        this.dependencies.access(
          "youtube",
          (account, request, check) =>
            updateYoutubeBroadcast(account, operation, request, check, prepare),
          {
            signal: deadline,
            metadataOutcome,
            expectedReadStatus: 200,
            requiredScopes: [
              "https://www.googleapis.com/auth/youtube",
              "https://www.googleapis.com/auth/youtube.force-ssl",
            ],
            capturedCurrent: () =>
              owner.generation === generation &&
              owner.authorization.session?.accountId === operation.accountId,
          },
        ),
      (video_id) => ({
        confirmed: true,
        acknowledged: true,
        video_id,
        details_available: false,
      }),
      signal,
    );
  }
  archive(input: ChapterRequest, signal: AbortSignal, commit?: ArchiveCommit) {
    const generation = this.dependencies.account("youtube").generation;
    return this.metadata(
      (deadline, observe) =>
        this.dependencies.access(
          "youtube",
          async (account, request, check) => {
            try {
              return await youtubeArchive(
                request,
                input,
                account.accountId!,
                generation,
                check,
                commit,
              );
            } catch (error) {
              if (error instanceof YoutubeMetadataError) throw error;
              throw new Error(
                "Check the connected YouTube account and refresh this review.",
              );
            }
          },
          {
            signal: deadline,
            accountOnly: true,
            retainRefresh: true,
            expectedReadStatus: 200,
            freshness: { type: "after", time: Date.now() },
            requiredScopes: [
              "https://www.googleapis.com/auth/youtube",
              "https://www.googleapis.com/auth/youtube.force-ssl",
            ],
            capturedCurrent: () =>
              this.dependencies.account("youtube").generation === generation,
            observer: {
              authorize: commit?.authorize,
              retryUnauthorized: false,
              matches: (_url, init) => init.method === "PUT",
              dispatch: () =>
                observe({ phase: "dispatched", videoId: input.videoId }),
              response: (status) =>
                observe({ phase: "response", videoId: input.videoId, status }),
            },
          },
        ),
      uncertain,
      signal,
    );
  }
  async metadata<T>(
    execute: (
      signal: AbortSignal,
      outcome: (state: YoutubeMetadataDispatch) => void,
    ) => Promise<T>,
    acknowledged: (videoId: string) => T,
    signal?: AbortSignal,
  ) {
    if (this.youtubeMetadataPending)
      throw new YoutubeMetadataError(
        "failure",
        "Stream details are already being saved. Wait, then reload before trying again.",
      );
    this.youtubeMetadataPending = true;
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let state: YoutubeMetadataDispatch = { phase: "idle" };
    const readState = (): YoutubeMetadataDispatch => state;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = execute(controller.signal, (value) => {
      state = value;
    });
    void work.then(
      () => {
        this.youtubeMetadataPending = false;
      },
      () => {
        this.youtubeMetadataPending = false;
      },
    );
    const deadline = new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort(new Error("YouTube metadata deadline elapsed"));
        try {
          youtubeMetadataFailure(
            state.phase === "response" ? state.status : undefined,
            state.phase !== "idle",
            new Error("YouTube metadata could not finish within 20 seconds."),
          );
          if (state.phase === "response") resolve(acknowledged(state.videoId));
        } catch (error) {
          reject(error);
        }
      }, 20000);
    });
    try {
      return await Promise.race([work, deadline]);
    } catch (error) {
      if (error instanceof YoutubeMetadataError) throw error;
      const current = readState();
      youtubeMetadataFailure(
        current.phase === "response" ? current.status : undefined,
        current.phase !== "idle",
        error,
      );
      if (current.phase === "response") return acknowledged(current.videoId);
      throw new YoutubeMetadataError(
        "failure",
        "YouTube metadata could not be prepared.",
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
}
