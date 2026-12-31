import type { Metadata } from "next";
import { Shell } from "../_site/shell";
import { Dashboard } from "./dashboard";

export const metadata: Metadata = {
  title: "Live dashboard · Stellar Price Guard",
  description: "Read the guard on Stellar testnet, break an oracle and watch the demo vault refuse.",
  alternates: { canonical: "/dashboard" },
};

export default function DashboardPage() {
  return (
    <Shell action={{ href: "/account", label: "Get an API key" }}>
      <Dashboard />
    </Shell>
  );
}
