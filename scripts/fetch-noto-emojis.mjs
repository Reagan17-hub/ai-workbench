import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const NOTO_EMOJIS = [
  "1f389", "1f525", "1f451", "1f3c6", "1f680", "2728", "1f4af", "1f44f", "1f973",
  "1fae1", "1f92f", "1f929", "1f60e", "1f4aa", "1f44d", "1f64f", "2764_fe0f",
  "1f602", "1f923", "1f62d", "1f921", "1f47b", "1f4a3", "1f631",
  "26a1", "1f4b8", "1f916", "1f9e0", "2615", "1f31f",
];

const outDir = join(process.cwd(), "public", "emojis", "noto");
await mkdir(outDir, { recursive: true });

let totalBytes = 0;
for (const codepoint of NOTO_EMOJIS) {
  const url = `https://fonts.gstatic.com/s/e/notoemoji/latest/${codepoint}/lottie.json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  const rawText = await response.text();
  JSON.parse(rawText);
  const compressed = gzipSync(Buffer.from(rawText, "utf8"), { level: 9 });
  await writeFile(join(outDir, `${codepoint}.tgs`), compressed);
  totalBytes += compressed.byteLength;
  console.log(`saved ${codepoint}.tgs (${compressed.byteLength} bytes)`);
}

console.log(`Done: ${NOTO_EMOJIS.length} files, ${(totalBytes / 1024).toFixed(1)} KiB total`);
