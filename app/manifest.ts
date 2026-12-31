import type { MetadataRoute } from "next";

/** Name and icons when someone adds the site to a home screen. */
export default function manifest(): MetadataRoute.Manifest {
  const icon = (src: string, size: number, purpose: "any" | "maskable") => ({ src: `/brand/${src}`, sizes: `${size}x${size}`, type: "image/png", purpose });
  return {
    name: "Stellar Price Guard",
    short_name: "Price Guard",
    description: "One price that several Stellar oracles agree on, or a clear refusal.",
    start_url: "/dashboard",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [icon("icon-192.png", 192, "any"), icon("icon-512.png", 512, "any"), icon("icon-maskable-192.png", 192, "maskable"), icon("icon-maskable-512.png", 512, "maskable")],
  };
}
