import { makeKickChatContext } from "../kick-chat-context.ts";
import {
  isRewardGroupOperation,
  type RewardGroupOperation,
  type AutomationPlatformResult,
  type PlatformPreparationPlan,
  type KickChat,
  type KickChatSender,
  type KickChatSendPlan,
  kickChatError,
  type KickChannelOperation,
  type KickRewardOperation,
  type KickBanOperation,
} from "@stream3/contracts";
import {
  KickRewardError,
  executeKickRewardProfile,
  kickRewardFailure,
  kickRewardDetails,
  kickRewardsRoot,
} from "../kick-reward-profile.ts";
import { KickBanError, executeKickBan, kickBanFailure } from "../kick-ban.ts";
import {
  rewardBatchExecution,
  rewardBatchFailure,
  observeRewardBatchDispatch,
} from "../reward-batch.ts";
import type { RewardGroupHooks } from "../reward-groups.ts";
import {
  executeRewardGroup,
  RewardGroupError,
} from "../reward-group-operation.ts";
import {
  KickChatError,
  kickChatFailure,
  sendKickChat,
  kickChatDelivery,
  type KickChatDelivery,
  type KickChatDispatch,
} from "../kick-chat.ts";
import {
  executeKickChannel,
  kickChannelFailure,
  KickChannelError,
} from "../kick-channel.ts";
import { type LiveAccounts, MetadataBusyError } from "../live.ts";
import type { AccountAccess, AccountView } from "./authority.ts";
export class KickControls {
  constructor(
    private readonly dependencies: {
      access: AccountAccess;
      account: (provider: "kick" | "kick-bot") => AccountView;
      stopping: () => boolean;
      metadata: LiveAccounts["withMetadata"];
      rewardGroups?: RewardGroupHooks;
    },
  ) {}
  async channel(
    operation: KickChannelOperation,
    cancellation?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    if (cancellation?.aborted)
      throw new KickChannelError(
        "failure",
        "Kick channel update canceled before dispatch.",
      );
    const controller = new AbortController();
    let state: KickChatDispatch = { phase: "idle" };
    let result: AutomationPlatformResult | undefined;
    const outcome = (error?: unknown) =>
      kickChannelFailure(state, result, error);
    let interrupt!: () => void;
    const stopped = new Promise<AutomationPlatformResult>((resolve, reject) => {
      interrupt = () => {
        controller.abort();
        try {
          resolve(outcome());
        } catch (error) {
          reject(error);
        }
      };
    });
    cancellation?.addEventListener("abort", interrupt, { once: true });
    if (cancellation?.aborted) interrupt();
    const timer = setTimeout(interrupt, 20000);
    const work = this.dependencies.metadata("kick", () =>
      this.dependencies.access(
        "kick",
        (account, request, check) =>
          executeKickChannel(account, operation, request, check, (value) => {
            result = value;
          }),
        {
          signal: controller.signal,
          observer: {
            matches: (url, init) =>
              new URL(url).origin === "https://api.kick.com" &&
              new URL(url).pathname === "/public/v1/channels" &&
              init.method === "PATCH",
            retryUnauthorized: false,
            dispatch: () => {
              state = { phase: "dispatched" };
            },
            response: (status) => {
              state = { phase: "response", status };
            },
          },
          retainRefresh: true,
          expectedReadStatus: 200,
          requiredScopes: ["channel:write"],
        },
      ),
    );
    try {
      await Promise.race([work, stopped]);
      return outcome();
    } catch (error) {
      if (error instanceof MetadataBusyError)
        throw new KickChannelError("failure", error.message);
      return outcome(error);
    } finally {
      clearTimeout(timer);
      cancellation?.removeEventListener("abort", interrupt);
    }
  }
  private kickRewardPending = false;
  async reward(
    input: KickRewardOperation | RewardGroupOperation,
    cancellation?: AbortSignal,
    prepare?: (plan: PlatformPreparationPlan) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    const operation = structuredClone(input);
    const write = operation.type !== "reward-get-info";
    const execution = isRewardGroupOperation(operation)
      ? rewardBatchExecution()
      : undefined;
    if (cancellation?.aborted)
      throw new KickRewardError(
        "failure",
        "Kick reward operation canceled before dispatch.",
      );
    if (write && this.kickRewardPending)
      throw new KickRewardError(
        "failure",
        "A Kick reward change is still pending. Wait before trying again.",
      );
    if (write) this.kickRewardPending = true;
    const controller = new AbortController();
    let state: KickChatDispatch = { phase: "idle" };
    let details: AutomationPlatformResult | undefined;
    const outcome = (error?: unknown) =>
      execution
        ? rewardBatchFailure(execution, error, RewardGroupError)
        : kickRewardFailure(
            operation as KickRewardOperation,
            state,
            details,
            error,
          );
    let interrupt!: () => void;
    const stopped = new Promise<AutomationPlatformResult>((resolve, reject) => {
      interrupt = () => {
        controller.abort();
        try {
          resolve(outcome());
        } catch (error) {
          reject(error);
        }
      };
    });
    cancellation?.addEventListener("abort", interrupt, { once: true });
    if (cancellation?.aborted) interrupt();
    const timer = setTimeout(interrupt, 20000);
    const work = this.dependencies.access(
      "kick",
      (account, request, check) => {
        if (isRewardGroupOperation(operation) && execution) {
          const clientId =
            this.dependencies.account("kick").authorization.session!.clientId;
          const current = () => {
            check();
            if (
              this.dependencies.account("kick").authorization.session
                ?.clientId !== clientId
            )
              throw new RewardGroupError(
                "failure",
                "Kick application changed.",
              );
          };
          return executeRewardGroup(
            account,
            operation,
            request,
            current,
            () => state,
            () => {
              state = { phase: "idle" };
            },
            clientId,
            this.dependencies.rewardGroups,
            execution,
            prepare,
          );
        }
        return executeKickRewardProfile(
          account,
          operation as KickRewardOperation,
          request,
          check,
        );
      },
      {
        signal: controller.signal,
        observer: {
          matches: (url, init) =>
            isRewardGroupOperation(operation)
              ? url.startsWith(`${kickRewardsRoot}/`) && init.method === "PATCH"
              : url ===
                  (operation.type === "reward-create"
                    ? kickRewardsRoot
                    : `${kickRewardsRoot}/${encodeURIComponent(operation.rewardId)}`) &&
                init.method ===
                  (operation.type === "reward-create" ? "POST" : "PATCH"),
          retryUnauthorized: false,
          dispatch: () => {
            state = { phase: "dispatched" };
            if (execution) observeRewardBatchDispatch(execution, state);
          },
          response: (status) => {
            state = { phase: "response", status };
            if (execution) observeRewardBatchDispatch(execution, state);
          },
          body: (value) => {
            if (!isRewardGroupOperation(operation))
              details = kickRewardDetails(value, operation);
          },
        },
        retainRefresh: true,
        expectedReadStatus: 200,
        requiredScopes: write
          ? ["channel:rewards:write"]
          : ["channel:rewards:read", "channel:rewards:write"],
      },
    );
    if (write) {
      const clear = () => {
        this.kickRewardPending = false;
      };
      void work.then(clear, clear);
    }
    try {
      const result = await Promise.race([work, stopped]);
      return write ? outcome() : result;
    } catch (error) {
      return outcome(error);
    } finally {
      clearTimeout(timer);
      cancellation?.removeEventListener("abort", interrupt);
    }
  }
  private kickBanPending = false;
  async ban(
    input: KickBanOperation,
    cancellation?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const operation = structuredClone(input);
    if (cancellation?.aborted)
      throw new KickBanError(
        "failure",
        "Kick moderation canceled before dispatch.",
      );
    if (this.kickBanPending)
      throw new KickBanError(
        "failure",
        "A Kick moderation request is still pending. Wait before trying again.",
      );
    this.kickBanPending = true;
    const controller = new AbortController();
    let state: KickChatDispatch = { phase: "idle" };
    let result: AutomationPlatformResult | undefined;
    const outcome = (error?: unknown) => kickBanFailure(state, result, error);
    let interrupt!: () => void;
    const stopped = new Promise<AutomationPlatformResult>((resolve, reject) => {
      interrupt = () => {
        controller.abort();
        try {
          resolve(outcome());
        } catch (error) {
          reject(error);
        }
      };
    });
    cancellation?.addEventListener("abort", interrupt, { once: true });
    if (cancellation?.aborted) interrupt();
    const timer = setTimeout(interrupt, 20000);
    const work = this.dependencies.access(
      "kick",
      (account, request, check) =>
        executeKickBan(account, operation, request, check, (value) => {
          result = value;
        }),
      {
        signal: controller.signal,
        observer: {
          matches: (url, init) =>
            new URL(url).origin === "https://api.kick.com" &&
            new URL(url).pathname === "/public/v1/moderation/bans" &&
            (init.method === "POST" || init.method === "DELETE"),
          retryUnauthorized: false,
          dispatch: () => {
            state = { phase: "dispatched" };
          },
          response: (status) => {
            state = { phase: "response", status };
          },
        },
        retainRefresh: true,
        expectedReadStatus: 200,
        requiredScopes: {
          all:
            operation.userLogin === undefined
              ? ["moderation:ban"]
              : ["moderation:ban", "channel:read"],
        },
      },
    );
    const clear = () => {
      this.kickBanPending = false;
    };
    void work.then(clear, clear);
    try {
      await Promise.race([work, stopped]);
      return outcome();
    } catch (error) {
      return outcome(error);
    } finally {
      clearTimeout(timer);
      cancellation?.removeEventListener("abort", interrupt);
    }
  }
  private readonly kickChatContext = makeKickChatContext();
  chatInternal(value: {
    messageId: string;
    accountId: string;
    text: string;
    senderId: string;
  }): boolean {
    const owner = this.dependencies.account("kick");
    return (
      !this.dependencies.stopping() &&
      owner.lifecycle === "open" &&
      owner.connection.status === "connected" &&
      owner.authorization.session?.accountId === value.accountId &&
      this.kickChatContext.matches({ ...value, generation: owner.generation })
    );
  }
  private kickChatWork?: Promise<AutomationPlatformResult>;
  async chat(
    input: KickChat,
    signal?: AbortSignal,
    allowCommands = false,
    prepare?: (plan: KickChatSendPlan) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    const message = structuredClone(input);
    const invalid = kickChatError(message, true, allowCommands);
    if (invalid) throw new KickChatError("failure", invalid);
    if (signal?.aborted)
      throw new KickChatError(
        "failure",
        "Kick message canceled before dispatch.",
      );
    if (this.kickChatWork)
      throw new KickChatError(
        "failure",
        "A Kick message is still being sent. Wait before trying again.",
      );
    const target = this.dependencies.account("kick");
    const targetId = target.authorization.session?.accountId;
    const targetGeneration = target.generation;
    const bot = this.dependencies.account("kick-bot");
    const botId =
      message.kickSender === "bot-account" &&
      bot.connection.status === "connected" &&
      bot.lifecycle === "open" &&
      bot.authorization.session?.scopes.includes("chat:write")
        ? bot.authorization.session.accountId
        : undefined;
    const botGeneration = bot.generation;
    const capturedCurrent = () =>
      !this.dependencies.stopping() &&
      target.lifecycle === "open" &&
      target.generation === targetGeneration &&
      target.authorization.session?.accountId === targetId &&
      target.connection.status === "connected" &&
      (botId === undefined ||
        (bot.lifecycle === "open" &&
          bot.generation === botGeneration &&
          bot.connection.status === "connected" &&
          bot.authorization.session?.accountId === botId &&
          bot.authorization.session.scopes.includes("chat:write")));
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let state: KickChatDispatch = { phase: "idle" };
    let delivery: KickChatDelivery = { type: "unconfirmed" };
    let sender: KickChatSender = message.kickSender ?? "user",
      fallback = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const outcome = (error?: unknown) =>
      kickChatFailure(state, delivery, error);
    const observer = {
      matches: (url: string, init: RequestInit) =>
        new URL(url).origin === "https://api.kick.com" &&
        new URL(url).pathname === "/public/v1/chat" &&
        init.method === "POST",
      dispatch: () => {
        if (
          sender !== "bot-account" &&
          !target.authorization.session?.scopes.includes("chat:write")
        )
          throw new KickChatError(
            "failure",
            "The broadcaster chat:write permission changed. Reconnect before sending.",
          );
        state = { phase: "dispatched" };
        delivery = { type: "unconfirmed" };
      },
      response: (status: number) => {
        state = { phase: "response", status };
      },
      body: (value: unknown) => {
        if (state.phase === "response" && state.status === 200) {
          delivery = kickChatDelivery(value, sender, fallback);
          if (
            !allowCommands &&
            capturedCurrent() &&
            targetId &&
            delivery.type === "accepted" &&
            delivery.result.message_id
          ) {
            this.kickChatContext.acknowledge({
              messageId: delivery.result.message_id,
              accountId: targetId,
              generation: targetGeneration,
              text: message.text,
              ...(sender === "bot"
                ? {}
                : { senderId: sender === "bot-account" ? botId : targetId }),
            });
          }
        }
      },
    };
    const work = this.dependencies.access(
      "kick",
      (account, primaryRequest, targetCheck) => {
        const check = () => {
          targetCheck();
          if (!capturedCurrent())
            throw new KickChatError(
              "failure",
              "Kick sender or channel changed. Try again.",
            );
        };
        const request = (url: string, init?: RequestInit) => {
          check();
          if (!target.authorization.session?.scopes.includes("chat:write"))
            throw new KickChatError(
              "failure",
              "Reconnect the broadcaster with chat:write before sending as the broadcaster or Kick built-in bot.",
            );
          return primaryRequest(url, init);
        };
        const execute = (
          requestBot?: (url: string, init?: RequestInit) => Promise<unknown>,
          botCheck?: () => void,
        ) =>
          sendKickChat(
            message,
            account.accountId!,
            request,
            () => {
              check();
              botCheck?.();
            },
            {
              state: () => state,
              delivery: () => delivery,
              select: (selected, usedFallback) => {
                sender = selected;
                fallback = usedFallback;
                state = { phase: "idle" };
                delivery = { type: "unconfirmed" };
              },
            },
            allowCommands,
            { botAccountId: botId, requestBot, prepare },
          );
        return botId === undefined
          ? execute()
          : this.dependencies.access(
              "kick-bot",
              (_bot, requestBot, botCheck) => execute(requestBot, botCheck),
              {
                signal: controller.signal,
                observer,
                retainRefresh: true,
                confirmReplyResponse: true,
                requiredScopes: ["chat:write"],
                capturedCurrent,
              },
            );
      },
      {
        signal: controller.signal,
        observer,
        retainRefresh: true,
        confirmReplyResponse: true,
        capturedCurrent,
      },
    );
    this.kickChatWork = work;
    const clear = () => {
      if (this.kickChatWork === work) this.kickChatWork = undefined;
    };
    void work.then(clear, clear);
    const deadline = new Promise<AutomationPlatformResult>(
      (resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort(new Error("Kick message deadline elapsed"));
          try {
            resolve(outcome());
          } catch (error) {
            reject(error);
          }
        }, 20000);
      },
    );
    try {
      return await Promise.race([work, deadline]);
    } catch (error) {
      return outcome(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  closeContext() {
    this.kickChatContext.close();
  }
  async drain() {
    await this.kickChatWork?.catch(() => {});
  }
}
