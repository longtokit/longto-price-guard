import { Address, FeeBumpTransaction, Keypair, Networks, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";

/** The subscription contract on testnet. Pinned, so a wrong or hacked server cannot redirect a payment. */
export const SUBSCRIPTION_CONTRACT = "CB4TWOU7EKTDXVR33VZKJWUHBHF4XI3H4OZD2RV3JE2TDS5GJVTW47F5";
const UNITS = 10_000_000n; // the payment token has 7 decimals
const MAX_FEE = 10_000_000; // 1 XLM

export interface Expected { contract: string; payer: string; account: string; planId: number; periods: number; maxTotal: number }

/** Throws unless the transaction is exactly the subscription that was asked for, within the limit. */
export function verifyPayment(xdr: string, e: Expected) {
  const bad = (why: string) => new Error(`The server returned an unexpected payment (${why}). It was not signed.`);
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  if (tx instanceof FeeBumpTransaction) throw bad("fee bump");
  if (tx.source !== e.payer) throw bad("payer");
  if (Number(tx.fee) > MAX_FEE) throw bad("fee");
  const op = tx.operations[0];
  if (tx.operations.length !== 1 || op.type !== "invokeHostFunction" || op.source) throw bad("operation");
  if (op.func.type !== "hostFunctionTypeInvokeContract") throw bad("operation");
  const call = op.func.invokeContract;
  if (Address.fromScAddress(call.contractAddress).toString() !== e.contract) throw bad("contract");
  if (call.functionName.toString() !== "subscribe") throw bad("function");
  const [payer, account, plan, periods, maxTotal, ...rest] = call.args.map((a) => scValToNative(a) as unknown);
  if (rest.length || payer !== e.payer) throw bad("payer");
  if (account !== e.account) throw bad("account");
  if (plan !== e.planId || periods !== e.periods) throw bad("plan");
  if (typeof maxTotal !== "bigint" || maxTotal <= 0n || maxTotal > BigInt(Math.floor(e.maxTotal * 1e7))) throw bad("amount");
  return { tx, total: Number(maxTotal) / Number(UNITS) };
}

export type Settled = "paid" | "failed" | "unknown";
type Tx = ReturnType<typeof verifyPayment>["tx"];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(url: string, method: string, params: object): Promise<{ status: string }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json()) as { result?: { status: string }; error?: { message: string } };
  if (!data.result) throw new Error(data.error?.message ?? `Stellar RPC answered ${res.status}`);
  return data.result;
}

/** Looks for the result of a payment. "unknown" means it may still go through. */
export async function settle(url: string, hash: string, attempts = 30, everyMs = 1500): Promise<Settled> {
  for (let i = 0; i < attempts; i++) {
    if (i) await wait(everyMs);
    try {
      const { status } = await call(url, "getTransaction", { hash });
      if (status === "SUCCESS") return "paid";
      if (status === "FAILED") return "failed";
    } catch {
      // read again
    }
  }
  return "unknown";
}

/** Signs, submits and waits. `onHash` runs before anything is sent. */
export async function pay(url: string, tx: Tx, payer: Keypair, onHash: (hash: string) => void, everyMs?: number): Promise<Settled> {
  tx.sign(payer);
  const hash = Buffer.from(tx.hash()).toString("hex");
  onHash(hash);
  try {
    const send = () => call(url, "sendTransaction", { transaction: tx.toXDR() });
    let sent = await send();
    // The network is busy and has not taken it: sending the same transaction again is safe.
    for (let i = 0; i < 5 && sent.status === "TRY_AGAIN_LATER"; i++) {
      await wait(everyMs ?? 3000);
      sent = await send();
    }
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") return "failed";
  } catch {
    // It may have arrived: look for it.
  }
  return settle(url, hash, undefined, everyMs);
}
