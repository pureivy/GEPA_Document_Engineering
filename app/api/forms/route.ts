/**
 * 양식함 목록·등록·빼기 (lib/forms/library.ts).
 * GET → { forms } · POST multipart `file`, `category`(없으면 파일 이름으로 정한다) → { id } · DELETE ?id= → { removed }
 */
import { jsonError } from "@/lib/agents/http";
import { addForm, listForms, removeForm } from "@/lib/forms/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 100 * 1024 * 1024;

export async function GET() {
  try {
    return Response.json({ forms: await listForms() });
  } catch (e) {
    return jsonError(500, `양식함을 읽지 못했습니다: ${(e as Error).message}`);
  }
}

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "multipart/form-data 요청이 필요합니다");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(400, "file 필드(양식)가 없습니다");
  if (file.size > MAX_BYTES) return jsonError(413, `파일이 너무 큽니다 (100MB 이하): ${file.name}`);
  const category = form.get("category");
  try {
    const id = addForm(file.name, new Uint8Array(await file.arrayBuffer()), typeof category === "string" ? category : undefined);
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return jsonError(422, `${file.name}: 양식함에 넣지 못했습니다 — ${(e as Error).message}`);
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  return removeForm(id) ? Response.json({ removed: id }) : jsonError(404, `양식함에 없습니다: ${id}`);
}
