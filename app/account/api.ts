/** Calls to this site's own API, and to Stellar RPC for submitting a signed payment. */
export class CallError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, o: { token?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/stellar/${path}`, {
      method,
      cache: "no-store",
      headers: {
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
        ...(o.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
  } catch {
    throw new CallError("The server does not answer. Check your connection and try again.", 0, "NETWORK");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new CallError(data?.error?.message ?? `The server answered ${res.status}.`, res.status, data?.error?.code ?? "HTTP_ERROR");
  return data as T;
}

async function rpc<T>(url: string, method: string, params: object): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.result as T;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Settled = "paid" | "failed" | "unknown";

/**
 * Submits a signed payment and waits for its result. `onHash` runs as soon as the hash is known.
 * "unknown" means it may still go through, so the payer must not simply pay again.
 */
export async function submitPayment(url: string, xdr: string, onHash: (hash: string) => void): Promise<Settled> {
  let sent: { status: string; hash: string };
  try {
    sent = await rpc(url, "sendTransaction", { transaction: xdr });
    // The network is busy and has not taken it: sending the same transaction again is safe.
    for (let i = 0; i < 5 && sent.status === "TRY_AGAIN_LATER"; i++) {
      await wait(3000);
      sent = await rpc(url, "sendTransaction", { transaction: xdr });
    }
  } catch {
    return "unknown"; // the request may have arrived
  }
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") return "failed";
  onHash(sent.hash);
  for (let i = 0; i < 40; i++) {
    await wait(1500);
    try {
      const { status } = await rpc<{ status: string }>(url, "getTransaction", { hash: sent.hash });
      if (status === "SUCCESS") return "paid";
      if (status === "FAILED") return "failed";
    } catch {
      // read again
    }
  }
  return "unknown";
}
