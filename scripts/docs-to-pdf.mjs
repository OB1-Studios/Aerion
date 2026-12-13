// Turns docs/TECHNICAL.md and docs/ARCHITECTURE.md into PDFs with Microsoft Edge (headless).
// Mermaid blocks are dropped: each one has a PNG copy (docs/diagrams/) right above it.
//   node scripts/docs-to-pdf.mjs        (needs: npx can fetch "marked")
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { marked } = await import(process.env.MARKED_PATH ?? "marked");
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");

const docs = [
  { md: "docs/TECHNICAL.md", pdf: "docs/Aerion-Technical-Documentation.pdf", title: "Aerion — Technical Documentation" },
  { md: "docs/ARCHITECTURE.md", pdf: "docs/Aerion-Architecture.pdf", title: "Aerion — Architecture" },
];

const css = `
@page { size: A4; margin: 16mm 15mm 18mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1f2523; }
.cover { border-bottom: 3px solid #214F41; padding-bottom: 10px; margin-bottom: 18px; display: flex; align-items: center; gap: 14px; }
.cover img { height: 46px; }
.cover .sub { color: #5b6662; font-size: 9.5pt; }
h1 { font-size: 21pt; color: #214F41; margin: 0 0 4px; }
h2 { font-size: 14.5pt; color: #214F41; border-bottom: 1px solid #d6dfdb; padding-bottom: 3px; margin: 22px 0 8px; break-after: avoid; }
h3 { font-size: 12pt; color: #29332F; margin: 16px 0 6px; break-after: avoid; }
p, li { orphans: 3; widows: 3; }
a { color: #214F41; text-decoration: none; }
code { font-family: Consolas, monospace; font-size: 9pt; background: #f1f4f2; padding: 0 3px; border-radius: 3px; }
pre { background: #f1f4f2; border: 1px solid #dfe6e2; border-radius: 6px; padding: 8px 10px; white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 9.3pt; break-inside: auto; }
tr { break-inside: avoid; }
th { background: #214F41; color: #fff; text-align: left; padding: 5px 7px; font-weight: 600; }
td { border-bottom: 1px solid #e3e9e6; padding: 5px 7px; vertical-align: top; }
tr:nth-child(even) td { background: #f7f9f8; }
img { max-width: 100%; display: block; margin: 8px auto 12px; break-inside: avoid; }
blockquote { border-left: 3px solid #C9A15F; margin: 8px 0; padding: 2px 12px; color: #4a5551; background: #fbf8f1; }
hr { border: none; border-top: 1px solid #d6dfdb; margin: 16px 0; }
`;

for (const d of docs) {
  let md = readFileSync(d.md, "utf8").replace(/\r\n/g, "\n").replace(/```mermaid\n[\s\S]*?```\n?/g, "");
  // The first heading becomes the cover.
  const [, heading = d.title] = md.match(/^# (.+)$/m) ?? [];
  md = md.replace(/^# .+$/m, "");
  const body = marked.parse(md, { gfm: true });
  const base = pathToFileURL(resolve(dirname(d.md)) + "/").href;
  const logo = pathToFileURL(resolve("assets/aerion-logo.png")).href;
  const html = `<!doctype html><html><head><meta charset="utf-8"><base href="${base}"><title>${d.title}</title><style>${css}</style></head><body>
<div class="cover"><img src="${logo}" alt=""><div><h1>${heading}</h1><div class="sub">BuilderSpace Challenge 2026 · https://aerion-706385395971.asia-south1.run.app · github.com/OB1-Studios/Aerion</div></div></div>
${body}</body></html>`;
  const tmp = join(dirname(d.md), `.${Date.now()}.print.html`);
  writeFileSync(tmp, html);
  try {
    execFileSync(edge, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=8000", `--print-to-pdf=${resolve(d.pdf)}`, pathToFileURL(resolve(tmp)).href], { stdio: "ignore" });
  } finally {
    rmSync(tmp, { force: true });
  }
  console.log(`${d.pdf}  ${Math.round(readFileSync(d.pdf).length / 1024)} KB`);
}
