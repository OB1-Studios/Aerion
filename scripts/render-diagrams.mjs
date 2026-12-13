// Renders the Mermaid blocks in docs/ARCHITECTURE.md to PNGs in docs/diagrams/ via mermaid.ink.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const names = ["1-system-overview", "2-code-structure", "3-weekly-run", "4-gemini-writes-code-checks", "5-one-payment", "6-data-model", "7-deployment-flow"];
const md = readFileSync("docs/ARCHITECTURE.md", "utf8").replace(/\r\n/g, "\n");
const blocks = [...md.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);
if (blocks.length !== names.length) throw new Error(`expected ${names.length} diagrams, found ${blocks.length}`);
mkdirSync("docs/diagrams", { recursive: true });

for (const [i, code] of blocks.entries()) {
  const config = { theme: "base", themeVariables: { primaryColor: "#eef4f1", primaryBorderColor: "#214F41", primaryTextColor: "#1a1a1a", lineColor: "#29332F", fontFamily: "Arial", fontSize: "16px" } };
  const text = `%%{init: ${JSON.stringify(config)}}%%\n${code}`;
  const b64 = Buffer.from(text, "utf8").toString("base64url");
  const url = `https://mermaid.ink/img/${b64}?type=png&bgColor=FFFFFF&width=1800`;
  let res;
  for (let attempt = 1; attempt <= 3; attempt++) {
    res = await fetch(url);
    if (res.ok) break;
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  if (!res.ok) throw new Error(`${names[i]}: HTTP ${res.status} ${await res.text()}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  writeFileSync(`docs/diagrams/${names[i]}.png`, bytes);
  console.log(`${names[i]}.png  ${Math.round(bytes.length / 1024)} KB`);
}
