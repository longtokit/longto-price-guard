import type { Metadata } from "next";
import { DEFAULT_RPC, loadDeployment } from "../../lib/config";
import { loadSubscriptionDeployment } from "../../lib/service/chain";
import { Shell } from "../_site/shell";
import { AccountPage } from "./account";

// Contract ids are read from deployments/ on each request.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "API keys and plan · Stellar Price Guard",
  description: "Sign in with your Stellar wallet, create API keys and pay for a plan on-chain.",
  alternates: { canonical: "/account" },
};

export default function Page() {
  const d = loadDeployment();
  const sub = loadSubscriptionDeployment();
  return (
    <Shell action={{ href: "/document/quickstart", label: "Quickstart" }}>
      <AccountPage
        feed={d?.live?.feed ?? d?.feed ?? "EURUSD"}
        // The public RPC address, never STELLAR_RPC_URL: that one can hold a provider key.
        rpcUrl={d?.rpcUrl ?? DEFAULT_RPC}
        billing={sub && { contract: sub.contract, unit: sub.tokenLabel }}
      />
    </Shell>
  );
}
