/** GET ?id= — 양식 파일. &preview=1 이면 목록에 보일 쪽 그림(svg) */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { jsonError } from "@/lib/agents/http";
import { formPreview, resolveForm } from "@/lib/forms/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const path = resolveForm(q.get("id") ?? "");
  if (!path) return jsonError(404, "양식함에 없는 양식입니다 — 목록을 새로 고쳐 주세요");
  if (q.get("preview") === "1") {
    const svg = await formPreview(path);
    if (!svg) return jsonError(404, "미리보기 그림이 없습니다");
    // 남이 넣은 문서에서 나온 svg 다 — 주소를 바로 열어도 스크립트가 돌지 않게 막는다
    const headers = { "Content-Type": "image/svg+xml", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" };
    return new Response(svg, { headers });
  }
  return new Response(new Uint8Array(readFileSync(path)), {
    headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(basename(path))}` },
  });
}
