import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "./config";

/** A contract call that failed in simulation or on-chain, with the contract error code if any. */
export class ContractCallError extends Error {
  constructor(
    message: string,
    public readonly codes: number[],
    public readonly raw: string,
  ) {
    super(message);
  }
}

function contractCodes(raw: string): number[] {
  return [...raw.matchAll(/Error\(Contract, #(\d+)\)/g)].map((m) => Number(m[1]));
}

export function server(url: string) {
  return new rpc.Server(url, { allowHttp: url.startsWith("http://") });
}

function build(source: Account, contractId: string, method: string, args: xdr.ScVal[], validSecs = 60) {
  return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(validSecs)
    .build();
}

/** Read-only call through simulation. No account or fee needed. */
export async function read<T = unknown>(
  url: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<T> {
  const source = new Account(Keypair.random().publicKey(), "0");
  const sim = await server(url).simulateTransaction(build(source, contractId, method, args));
  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractCallError(`${method} failed`, contractCodes(sim.error), sim.error);
  }
  if (!sim.result) throw new ContractCallError(`${method} returned nothing`, [], "");
  return scValToNative(sim.result.retval) as T;
}

export interface InvokeResult<T> {
  hash: string;
  ledger: number;
  value: T;
}

/** Simulate, assemble, sign with `signer`, submit and wait for the result. */
export async function invoke<T = unknown>(
  url: string,
  signer: Keypair,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<InvokeResult<T>> {
  const s = server(url);
  const account = await s.getAccount(signer.publicKey());
  const tx = build(account, contractId, method, args);
  const sim = await s.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractCallError(`${method} rejected in simulation`, contractCodes(sim.error), sim.error);
  }
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(signer);
  const sent = await s.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    const raw = sent.errorResult?.toXDR("base64") ?? "send error";
    throw new ContractCallError(`${method} was not accepted`, [], raw);
  }
  const done = await s.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new ContractCallError(`${method} failed on-chain (${done.status}) tx ${sent.hash}`, [], done.status);
  }
  const value = done.returnValue ? (scValToNative(done.returnValue) as T) : (undefined as T);
  return { hash: sent.hash, ledger: done.ledger, value };
}

/**
 * Simulate and assemble a call for someone else to sign. Returns the unsigned transaction XDR.
 * `source` pays the fee and authorises the call by signing the transaction.
 * Valid for 5 minutes, because a person reads and signs it in a wallet.
 */
export async function prepareUnsigned(
  url: string,
  source: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<string> {
  const s = server(url);
  const tx = build(await s.getAccount(source), contractId, method, args, 300);
  const sim = await s.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractCallError(`${method} rejected in simulation`, contractCodes(sim.error), sim.error);
  }
  return rpc.assembleTransaction(tx, sim).build().toXDR();
}
