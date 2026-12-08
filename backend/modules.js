/* Feature modules (Step 6). Each module: routes(R, ctx) and cron(env, ctx, minute). ctx = shared helpers below. */
import * as trade from "./eng_trade.js";
import * as more from "./eng_more.js";
import * as hdw from "./hdw.js";
import * as pushn from "./pushn.js";
import * as palert from "./eng_alert.js";   /* v8.2 server price alerts */
import * as support from "./eng_support.js";   /* v8.6 support tickets */
import * as kyc from "./eng_kyc.js";   /* v8.6 optional KYC */
import * as staff from "./eng_staff.js";   /* v8.7 team members: roles and permissions */
import * as report from "./eng_report.js";   /* v8.7 reports, payments, user segments */
import * as bcast from "./eng_bcast.js";   /* v8.7 broadcast + scheduled notifications */
import * as copy from "./eng_copy.js";   /* v8.8 copy trading position engine */
import * as apitrade from "./eng_apitrade.js";   /* v8.9 API Trade: signal copy on the user's own exchange, commission from app wallet */
import * as atbot from "./eng_atbot.js";   /* v8.9.2 Telegram admin bot + sign-up / login / error alerts (before acct so its audit applies) */
import * as media from "./eng_media.js";   /* v9.2 admin media files in R2 (Withdraw video, API Trade images) */
import * as vip from "./eng_vip.js";   /* v9.4 VIP Investment Plans (replaces Earn) */
import * as ipblock from "./eng_ipblock.js";   /* v9.5 IP block: owner blocks exact IPs, enforced in worker.js fetch() */
import * as acct from "./eng_acct.js";   /* v8.0: keep last, it wraps routes of the others (2FA, audit log) */
export const MODULES = [trade, more, hdw, pushn, palert, support, kyc, staff, report, bcast, copy, apitrade, atbot, media, vip, ipblock, acct];
