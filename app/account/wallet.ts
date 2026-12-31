/**
 * The visitor's own wallet: Varial (formerly Freighter), through Stellar's SDK.
 * Secret keys stay in the extension. This page only receives an address and signatures.
 */
const TESTNET = "Test SDF Network ; September 2015";

export class WalletError extends Error {
  constructor(message: string, readonly missing = false) {
    super(message);
  }
}

// The SDK needs `window`, so it is loaded on first use.
const sdk = () => import("@stellar/varial-sdk");

const reason = (e: { message?: string } | undefined, fallback: string) => new WalletError(e?.message || fallback);

/** Asks for the active address, and checks that the wallet is on testnet. */
export async function connect(): Promise<string> {
  const w = await sdk();
  if (!(await w.isConnected()).isConnected) throw new WalletError("No Stellar wallet was found in this browser.", true);
  const access = await w.requestAccess();
  if (access.error || !access.address) throw reason(access.error, "The wallet did not share an address.");
  const net = await w.getNetworkDetails();
  if (net.error) throw reason(net.error, "The wallet did not report its network.");
  if (net.networkPassphrase !== TESTNET) throw new WalletError("Your wallet is on another network. Switch it to Testnet, then try again.");
  return access.address;
}

/** SEP-53 signature as base64. */
export async function signMessage(message: string, address: string): Promise<string> {
  const r = await (await sdk()).signMessage(message, { address, networkPassphrase: TESTNET });
  if (r.error || !r.signedMessage) throw reason(r.error, "The message was not signed.");
  sameSigner(r.signerAddress, address);
  return typeof r.signedMessage === "string" ? r.signedMessage : btoa(String.fromCharCode(...new Uint8Array(r.signedMessage)));
}

export async function signTransaction(xdr: string, address: string): Promise<string> {
  const r = await (await sdk()).signTransaction(xdr, { address, networkPassphrase: TESTNET });
  if (r.error || !r.signedTxXdr) throw reason(r.error, "The payment was not signed.");
  sameSigner(r.signerAddress, address);
  return r.signedTxXdr;
}

function sameSigner(signer: string, address: string) {
  if (signer && signer !== address) throw new WalletError("The wallet signed with another account. Select the account you signed in with.");
}
