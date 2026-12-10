/**
 * Stage export: DocModel → out.hwpx (+ validation report) and page SVG cache, all under a
 * stage directory (data/projects/<id>/<stage>/).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { removeSync } from "../fsSafe";
import { join } from "node:path";
import { lintGovStyle } from "../docmodel/govLint";
import { buildHwpx, type BuildOptions } from "./build";
import { validateHwpx, renderPagesSvg } from "./validate";
import { embedPreview } from "./preview";
import { buildLaidOut } from "./keepPass";
import { hangulLayout, pngPageSvg } from "./hangul";
import { pageSplitWarnings } from "./pageSplit";
import { onePageWarnings } from "./onePage";
import { dropPageNumber, stripPageNumberXml } from "./pageNumber";
import type { DocModel } from "../docmodel/schema";
import type { ExportReportDTO } from "../contracts";

export interface ExportResult {
  report: ExportReportDTO;
  hwpxPath: string;
  bytes: Uint8Array;
}

export function sha1(bytes: Uint8Array): string {
  return createHash("sha1").update(bytes).digest("hex").slice(0, 16);
}

export async function exportStageDoc(stageDir: string, doc: DocModel, opts: BuildOptions = {}, extraWarnings: string[] = []): Promise<ExportResult> {
  mkdirSync(stageDir, { recursive: true });
  // 배치 보정 — 표를 쪽 끝까지 채우고, 쪽 끝에 홀로 남은 제목을 다음 쪽으로(keepPass.ts)
  let built;
  let layoutError: string | undefined;
  try {
    built = await buildLaidOut(doc, opts);
  } catch (e) {
    // 배치 확인에 실패하면 빌드 결과를 그대로 쓴다 — 조용히 넘기지 않고 경고로 남긴다
    layoutError = (e as Error).message;
    built = buildHwpx(doc, opts);
  }
  const v = await validateHwpx(built.bytes);
  // page SVGs are rendered once here: they seed the render cache and page 0 becomes the
  // Preview/PrvImage.png thumbnail (a repack that does not change the layout)
  let bytes = built.bytes;
  let svgs: string[] = [];
  const warnings = built.report.warnings.map((w) => (w.blockId ? `[${w.blockId}] ${w.message}` : w.message));
  if (layoutError) warnings.push(`쪽·줄 맞춤을 건너뛰었습니다: ${layoutError}`);
  warnings.push(...extraWarnings);
  // 행정업무운영 편람 작성 기준(docs/design-system/gov-manual.md) — deterministic checks, non-blocking
  for (const i of lintGovStyle(doc)) warnings.push(`[편람${i.severity === "info" ? "·참고" : ""}·${i.rule}]${i.blockId ? ` [${i.blockId}]` : ""} ${i.message}${i.fix ? ` → ${i.fix}` : ""}`);
  if (v.ok) {
    try {
      let r = await renderPages(built.bytes);
      // 한 장짜리 문서에는 쪽번호를 찍지 않는다(담당자 2026-11-18) — 빼고 미리보기를 다시 그린다(꼬리말 자리라 배치는 그대로)
      if (noPageNumber(doc, r.svgs.length)) {
        const dp = dropPageNumber(built.bytes);
        if (dp.removed) {
          built = { ...built, bytes: dp.bytes, sectionXml: stripPageNumberXml(built.sectionXml) };
          bytes = built.bytes;
          r = await renderPages(built.bytes);
        }
      }
      svgs = r.svgs;
      // 한글이 나눈 쪽으로 장·절이 애매하게 쪼개졌는지(pageSplit.ts) — 한글이 없으면 쪽 글이 없어 건너뛴다
      if (r.texts) warnings.push(...pageSplitWarnings(r.texts));
      // 원페이지(간략) 업무보고가 한 쪽을 넘겼는지(onePage.ts) — 뒷장 참고는 세지 않는다
      if (r.texts) warnings.push(...onePageWarnings(doc, r.texts));
      const pv = await embedPreview(built.bytes, svgs[0]);
      bytes = pv.bytes;
      if (!pv.embedded && pv.error) warnings.push(`미리보기 이미지 생성 실패: ${pv.error}`);
    } catch (e) {
      warnings.push(`렌더 실패: ${(e as Error).message}`);
    }
  }
  const hash = sha1(bytes);
  const hwpxPath = join(stageDir, "out.hwpx");
  writeFileSync(hwpxPath, bytes);
  writeFileSync(join(stageDir, "out.section0.xml"), built.sectionXml);
  if (svgs.length) writeRenderCache(stageDir, hash, svgs);
  const report: ExportReportDTO = {
    ok: v.ok,
    pageCount: svgs.length || v.pageCount,
    contentLossCount: v.contentLoss?.count ?? null,
    appendedStyles: built.report.appendedStyles.length,
    warnings,
    errors: v.errors,
    builtAt: new Date().toISOString(),
    hash,
  };
  writeFileSync(join(stageDir, "export-report.json"), JSON.stringify(report, null, 2));
  return { report, hwpxPath, bytes };
}

/**
 * 쪽번호를 뺄 문서인가 — 한 쪽짜리이거나, 원페이지(간략) 업무보고. 원페이지는 본문이 한 장이고 뒤의 「참고」 쪽은 붙임이라
 * 쪽이 늘어도 번호를 찍지 않는다(2026-11-30 AX 한 장 계획: 참고 뒷장이 붙자 「- 1 -」이 찍혔다).
 */
export function noPageNumber(doc: DocModel, pages: number): boolean {
  return pages === 1 || (doc.family === "report" && doc.meta.형태 === "간략");
}

/**
 * 미리보기 쪽 그림 — 한글이 있으면 한글이 그린 그림(내려받는 파일과 똑같다), 없으면 rhwp.
 * rhwp 는 한글과 배치가 달라 미리보기와 내려받은 파일의 쪽 넘김이 어긋났다(담당자 2026-10-13).
 */
async function renderPages(bytes: Uint8Array): Promise<{ svgs: string[]; texts?: string[] }> {
  const hw = await hangulLayout(bytes, { images: true });
  if (hw?.pngs.length) return { svgs: hw.pngs.map(pngPageSvg), texts: hw.texts };
  return { svgs: await renderPagesSvg(bytes) };
}

function writeRenderCache(stageDir: string, hash: string, svgs: string[]): string {
  const dir = join(stageDir, "render", hash);
  mkdirSync(dir, { recursive: true });
  svgs.forEach((svg, i) => writeFileSync(join(dir, `page-${i}.svg`), svg));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ pages: svgs.length, hash, renderedAt: new Date().toISOString() }));
  // prune older renders (keep the 3 newest)
  const renderRoot = join(stageDir, "render");
  const dirs = readdirSync(renderRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ name: d.name, t: statMtime(join(renderRoot, d.name)) })).sort((a, b) => b.t - a.t);
  for (const d of dirs.slice(3)) removeSync(join(renderRoot, d.name));
  return dir;
}

export function readExportReport(stageDir: string): ExportReportDTO | null {
  const p = join(stageDir, "export-report.json");
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8")) as ExportReportDTO;
}

/** Render (or reuse cached) page SVGs for the current out.hwpx. Returns page count and hash. */
export async function ensureRendered(stageDir: string): Promise<{ pages: number; hash: string; dir: string } | null> {
  const hwpxPath = join(stageDir, "out.hwpx");
  if (!existsSync(hwpxPath)) return null;
  const bytes = new Uint8Array(readFileSync(hwpxPath));
  const hash = sha1(bytes);
  const dir = join(stageDir, "render", hash);
  if (existsSync(join(dir, "manifest.json"))) {
    const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { pages: number };
    return { pages: m.pages, hash, dir };
  }
  const { svgs } = await renderPages(bytes);
  writeRenderCache(stageDir, hash, svgs);
  return { pages: svgs.length, hash, dir };
}

function statMtime(p: string): number {
  try {
    return readFileSync(join(p, "manifest.json"), "utf8").length > 0 ? Date.parse(JSON.parse(readFileSync(join(p, "manifest.json"), "utf8")).renderedAt ?? 0) || 0 : 0;
  } catch {
    return 0;
  }
}

export function readPageSvg(stageDir: string, hash: string, page: number): string | null {
  const p = join(stageDir, "render", hash, `page-${page}.svg`);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}
