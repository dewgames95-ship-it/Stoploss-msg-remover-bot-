/* Feature modules (Step 6). Each module: routes(R, ctx) and cron(env, ctx, minute). ctx = shared helpers below. */
import * as trade from "./eng_trade.js";
import * as more from "./eng_more.js";
import * as hdw from "./hdw.js";
import * as pushn from "./pushn.js";
import * as palert from "./eng_alert.js";   /* v8.2 server price alerts */
import * as support from "./eng_support.js";   /* v8.6 support tickets */
import * as kyc from "./eng_kyc.js";   /* v8.6 optional KYC */
import * as acct from "./eng_acct.js";   /* v8.0: keep last, it wraps routes of the others (2FA, audit log) */
export const MODULES = [trade, more, hdw, pushn, palert, support, kyc, acct];
