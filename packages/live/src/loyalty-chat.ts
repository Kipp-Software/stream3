import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import { workflow } from "@stream3/workflows";
import type { AudienceViewer } from "./audience.ts";

type Trigger = AudienceViewer & {
  observedAt: number;
  isCommand: boolean;
  isLive: boolean;
};
/** Only called after the channel-level message receipt has been admitted.
 * Rejected chats never change last_credit. No per-message award receipts. */
export function creditChat(db: Db, p: Trigger) {
  return workflow(
    db
      .run(sql`insert into loyalty_wallets(owner,viewer,delta,last_credit)
 select c.id,${p.userId},c.bonus,${p.observedAt} from loyalty_currencies c
 left join loyalty_wallets w on w.owner=c.id and w.viewer=${p.userId}
 where c.platform=${p.platform} and c.account=${p.accountId} and c.attached=1 and c.enabled=1
 and not exists(select 1 from loyalty_rule_controls rc where rc.owner=c.id and rc.chat=0)
 and c.bonus is not null and (c.live_only=0 or ${Number(p.isLive)}=1)
 and (c.exclude_commands=0 or ${Number(p.isCommand)}=0)
 and (w.last_credit is null or w.last_credit<=${p.observedAt}-c.cooldown_ms)
 on conflict(owner,viewer) do update set delta=delta+excluded.delta,last_credit=excluded.last_credit`)
      .pipe(Effect.asVoid),
  );
}
