/**
 * Bundles the whole app (React + @market/core + CSS + embedded Arabic font) into ONE
 * self-contained HTML file that runs offline by double-clicking it.
 *   bun run build   →  dist/souq-pos.html
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const out = await Bun.build({
  entrypoints: [join(root, "src/main.tsx")],
  minify: true,
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!out.success) {
  for (const l of out.logs) console.error(l);
  process.exit(1);
}
const js = (await out.outputs[0]!.text()).replaceAll("</script", "<\\/script");
const css = readFileSync(join(root, "assets/fonts.css"), "utf8") + "\n" + readFileSync(join(root, "src/styles.css"), "utf8");

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>سوق — نظام السوبرماركت · Souq POS</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0f766e"/><text x="16" y="23" font-size="20" text-anchor="middle" fill="#fff" font-family="sans-serif">س</text></svg>')}">
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<noscript>JavaScript is required.</noscript>
<script>${js}</script>
</body>
</html>
`;
mkdirSync(join(root, "dist"), { recursive: true });
for (const file of [join(root, "dist/souq-pos.html"), join(root, "../../souq-pos.html")]) {
  writeFileSync(file, html);
  console.log(`✓ ${file}  ${(html.length / 1024).toFixed(0)} KB`);
}
