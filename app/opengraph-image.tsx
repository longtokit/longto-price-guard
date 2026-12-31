import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Stellar Price Guard: one safe price from several oracles, or a clear refusal";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const rows = [
  ["Oracle A", "1.0677", "OK"],
  ["Oracle B", "1.0677", "OK"],
  ["Oracle C", "1.3346", "OUTLIER"],
];

const logo = `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), "public", "brand", "logo.svg")).toString("base64")}`;

/** Share card. The prices illustrate the +25% case from `npm run demo`. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#f6f7f9", color: "#14171f", padding: 72, justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 540 }}>
          <img src={logo} height={52} width={361} />
          <div style={{ fontSize: 76, lineHeight: 1.05, marginTop: 36 }}>Check the price before you use it.</div>
          <div style={{ fontSize: 28, color: "#5d6573", marginTop: 28 }}>stellar.longtokit.xyz</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", width: 440, background: "#fff", border: "2px solid #e3e6eb", borderRadius: 20, padding: 32 }}>
          {rows.map(([name, price, status]) => (
            <div key={name} style={{ display: "flex", justifyContent: "space-between", fontSize: 28, padding: "14px 0" }}>
              <div style={{ display: "flex", width: 130 }}>{name}</div>
              <div style={{ display: "flex", width: 100 }}>{price}</div>
              <div style={{ display: "flex", width: 130, justifyContent: "flex-end", color: status === "OK" ? "#0f7b4b" : "#b42318" }}>{status}</div>
            </div>
          ))}
          <div style={{ display: "flex", marginTop: 20, background: "#fdecea", color: "#b42318", borderRadius: 12, padding: "18px 24px", fontSize: 32 }}>Price refused</div>
        </div>
      </div>
    ),
    size,
  );
}
