import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withWorkspace } from "@/lib/auth";
import { linuxArchive } from "@/lib/codex-week";
import { codexConnectorEnabled } from "@/lib/codex-connector";

export const runtime = "nodejs";

export const GET = withWorkspace(async (request) => {
  if (!codexConnectorEnabled()) return Response.json({ error: "Codex 本机同步试点尚未启用" }, { status: 404 });
  if (new URL(request.url).searchParams.get("platform") === "linux") {
    const archive = await readFile(join(process.cwd(), "scripts", linuxArchive));
    return new Response(archive, { headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${linuxArchive}"`,
      "X-Content-Type-Options": "nosniff",
    } });
  }
  const raw = await readFile(join(process.cwd(), "scripts", "codex-connector.windows.ps1"));
  const hasBom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
  const script = hasBom ? raw.subarray(3) : raw;
  // Windows PowerShell 5.1 needs a single UTF-8 BOM for the Chinese prompts.
  return new Response(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), script]), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ai-workbench-codex-quota.ps1"',
      "X-Content-Type-Options": "nosniff",
    },
  });
});
