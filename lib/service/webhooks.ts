import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { ApiError } from "./errors";

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) blocked.addSubnet(net, bits, "ipv4");

/** IPv6: only global unicast (2000::/3) is allowed, minus the 6to4 range that can embed private IPv4. */
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const sixToFour = new BlockList();
sixToFour.addSubnet("2002::", 16, "ipv6");

export function isPublicIp(ip: string): boolean {
  if (isIP(ip) === 4) return !blocked.check(ip, "ipv4");
  return isIP(ip) === 6 && globalV6.check(ip, "ipv6") && !sixToFour.check(ip, "ipv6");
}

/** Refuses URLs that would make our server call itself or a private network. */
export async function assertPublicHttps(url: string) {
  const bad = (why: string) => new ApiError(400, "BAD_WEBHOOK_URL", why);
  if (typeof url !== "string" || url.length > 500 || !URL.canParse(url)) throw bad("url is not valid");
  const u = new URL(url);
  if (u.protocol !== "https:" || u.username || u.password) throw bad("url must be https without credentials");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  let ips: string[];
  try {
    ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  } catch {
    throw bad("host does not resolve");
  }
  if (ips.length === 0 || !ips.every(isPublicIp)) throw bad("url must point to a public address");
}

/** Header value `t=<unix>,v1=<hex>`; the SDK's `verifyWebhook` checks it. */
export function signWebhook(secret: string, body: string, at: number): string {
  return `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;
}

/** Delivers one event with up to 3 attempts. Returns whether the receiver answered 2xx. */
export async function deliver(
  hook: { url: string; secret: string },
  body: string,
  at: number,
  send: typeof fetch = fetch,
  check: (url: string) => Promise<void> = assertPublicHttps,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    try {
      await check(hook.url); // DNS may have changed since the webhook was created
      const r = await send(hook.url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-price-guard-signature": signWebhook(hook.secret, body, at) },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
      if (r.ok) return true;
    } catch {
      // retry
    }
  }
  return false;
}
