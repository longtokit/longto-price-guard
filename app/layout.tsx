import type { Metadata } from "next";
import { SITE_URL } from "../lib/site";
import "./globals.css";

const title = "Stellar Price Guard · LongToKit";
const description = "Price checks for bots, risk teams and agents on Stellar: one agreed price, or a clear refusal.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title,
  description,
  openGraph: { title, description, siteName: "LongToKit", type: "website" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
