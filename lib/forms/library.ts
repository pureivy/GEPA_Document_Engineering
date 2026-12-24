/**
 * 양식함 — 진흥원에서 실제로 쓰는 한글 양식을 모아 두고, 「양식 맞춰 쓰기」에서 파일을 찾아 올리는 대신 목록에서 고른다
 * (담당자 2026-12-24: "양식을 각자 선택할 수 있어야 하는데 사람마다 양식이 다르다").
 *
 *   <data>/forms/<분류>/<파일>.hwpx|.hwp   폴더 이름이 곧 분류다. 탐색기로 직접 넣어도 목록에 뜬다
 *   <data>/forms/.cards.json               카드 캐시(크기·수정 시각이 바뀐 파일만 다시 읽는다)
 *   <data>/forms/.previews/                목록에 보일 쪽 그림(svg) 캐시
 *   <data>/forms/.trash/                   화면에서 뺀 양식 — 지우지 않고 옮겨 둔다
 *
 * 프로그램은 직원 PC마다 따로 깔리므로, 여럿이 같은 양식함을 쓰려면 GEPA_FORMS_DIR 에 공유 폴더를 적는다.
 * 고른 양식은 브라우저가 받아 올린 파일과 똑같이 프로젝트에 올린다 — 뒤의 처리(lib/template)는 달라지지 않는다.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { FormCardDTO } from "../contracts";
import { extractReferenceText, hwpToHwpx } from "../reference/extract";
import { sha1 } from "../hwpx/export";
import { asLaidOutByHangul, rhwp } from "../hwpx/validate";
import { cardFromText } from "../report/examples";
import { dataDir } from "../storage/paths";
import { readTemplate } from "../template/engine";
import { TEMPLATE_EXTENSIONS } from "../template/store";

export const DEFAULT_CATEGORY = "기타";

/** 파일 이름으로 분류를 정한다 — 앞의 것이 먼저다("결과 및 정산보고"는 결과보고서, "계획 변경 결과보고"도 결과보고서) */
const CATEGORY_RULES: readonly [RegExp, string][] = [
  [/결과\s*(?:및\s*정산\s*)?보고/, "결과보고서"],
  [/정산/, "정산보고서"],
  [/공고/, "공고문"],
  [/현황|업무\s*보고|추진\s*보고/, "업무보고"],
  [/계획/, "사업계획서"],
];

export function guessCategory(fileName: string): string {
  return CATEGORY_RULES.find(([re]) => re.test(fileName))?.[1] ?? DEFAULT_CATEGORY;
}

export function formsDir(): string {
  const shared = process.env.GEPA_FORMS_DIR?.trim();
  return shared ? resolve(shared) : join(dataDir(), "forms");
}

function isForm(name: string): boolean {
  // "~$" 는 한글·오피스가 열어 둔 파일의 잠금 파일이다
  return !/^[.~]/.test(name) && (TEMPLATE_EXTENSIONS as readonly string[]).includes(extname(name).toLowerCase());
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && isForm(e.name)) out.push(p);
  }
  return out;
}

/** id(양식함 기준 상대 경로, / 구분) → 실제 경로. 양식함 밖을 가리키거나 없는 양식이면 null */
export function resolveForm(id: string, dir = formsDir()): string | null {
  if (!id || id.includes("\0") || isAbsolute(id)) return null;
  const root = resolve(dir);
  const p = resolve(root, id);
  if (!p.startsWith(root + sep)) return null;
  if (relative(root, p).split(sep).some((s) => s.startsWith("."))) return null;
  return isForm(basename(p)) && existsSync(p) && statSync(p).isFile() ? p : null;
}

/**
 * 첫 쪽이 표지인가 — 진흥원 문서는 첫 쪽이 대개 똑같은 결재 표지라, 첫 쪽만 보이면 양식을 구별할 수 없었다(2026-12-24).
 * 표지는 글자가 적다: 둘째 쪽 글자가 두 배를 넘으면 첫 쪽을 표지로 본다.
 */
export function previewPage(svgs: string[]): number {
  const chars = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].reduce((n, m) => n + m[1].replace(/<[^>]+>|\s+/g, "").length, 0);
  return svgs.length > 1 && chars(svgs[1]) > chars(svgs[0]) * 2 ? 1 : 0;
}

interface Look {
  svg: string;
  pages: number;
}

/** 첫 두 쪽을 그려 본문이 드러나는 쪽을 고르고, 쪽수를 센다 */
async function render(path: string, raw: Uint8Array): Promise<Look> {
  const m = await rhwp();
  const doc = new m.HwpDocument(asLaidOutByHangul(extname(path).toLowerCase() === ".hwp" ? hwpToHwpx(raw) : raw));
  try {
    const pages = doc.pageCount();
    const svgs: string[] = [];
    for (let i = 0; i < Math.min(2, pages); i++) svgs.push(doc.renderPageSvg(i));
    return { svg: svgs[previewPage(svgs)], pages };
  } finally {
    doc.free?.();
  }
}

function previewFile(raw: Uint8Array, dir: string): string {
  return join(dir, ".previews", `${sha1(raw)}.svg`);
}

function savePreview(raw: Uint8Array, dir: string, svg: string): void {
  try {
    const f = previewFile(raw, dir);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, svg, "utf8");
  } catch {
    /* 읽기 전용 공유 폴더 — 볼 때마다 그린다 */
  }
}

/**
 * 목록에 보일 그림 — svg 그대로 준다(png 로 바꾸면 한 장에 12초까지 걸렸다, 2026-12-24 실측). 그리지 못하면 null(화면은 아이콘을 보인다).
 */
export async function formPreview(path: string, dir = formsDir()): Promise<string | null> {
  try {
    const raw = new Uint8Array(readFileSync(path));
    const cached = previewFile(raw, dir);
    if (existsSync(cached)) return readFileSync(cached, "utf8");
    const { svg } = await render(path, raw);
    savePreview(raw, dir, svg);
    return svg;
  } catch (e) {
    console.error(`[forms] ${basename(path)} 미리보기 실패: ${(e as Error).message}`);
    return null;
  }
}

interface CacheEntry {
  size: number;
  mtimeMs: number;
  card: FormCardDTO;
}

function readCache(file: string): Record<string, CacheEntry> {
  try {
    const j: unknown = JSON.parse(readFileSync(file, "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, CacheEntry>) : {};
  } catch {
    return {};
  }
}

async function describe(path: string, id: string, size: number, dir: string): Promise<FormCardDTO> {
  const name = basename(path);
  const category = id.includes("/") ? id.split("/")[0] : DEFAULT_CATEGORY;
  const base: FormCardDTO = { id, fileName: name, name: name.replace(/\.[^.]+$/, ""), category, size, pages: null, outline: [], error: null };
  try {
    const raw = new Uint8Array(readFileSync(path));
    const outline = cardFromText(id, name, extractReferenceText(name, raw).text, null).outline.slice(0, 8);
    // 그리지 못해도 양식으로는 쓸 수 있다 — 쪽수만 비운다
    const look = await render(path, raw).catch(() => null);
    if (look) savePreview(raw, dir, look.svg);
    return { ...base, outline, pages: look?.pages ?? null };
  } catch (e) {
    return { ...base, error: (e as Error).message.slice(0, 200) };
  }
}

export async function listForms(dir = formsDir()): Promise<FormCardDTO[]> {
  const cacheFile = join(dir, ".cards.json");
  const cache = readCache(cacheFile);
  const next: Record<string, CacheEntry> = {};
  let changed = false;
  for (const path of walk(dir)) {
    const id = relative(dir, path).split(sep).join("/");
    const st = statSync(path);
    const hit = cache[id];
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) next[id] = hit;
    else {
      next[id] = { size: st.size, mtimeMs: st.mtimeMs, card: await describe(path, id, st.size, dir) };
      changed = true;
    }
  }
  if (changed || Object.keys(cache).length !== Object.keys(next).length) {
    try {
      writeFileSync(cacheFile, JSON.stringify(next), "utf8");
    } catch {
      /* 공유 폴더가 읽기 전용이면 캐시 없이 쓴다 */
    }
  }
  return Object.values(next)
    .map((e) => e.card)
    .sort((a, b) => a.category.localeCompare(b.category, "ko") || a.name.localeCompare(b.name, "ko"));
}

function safeSegment(s: string): string {
  return s.replace(/[\\/:*?"<>|\0]/g, "_").replace(/^[.\s]+/, "").replace(/[.\s]+$/, "").slice(0, 150);
}

/**
 * 양식을 양식함에 넣는다. 양식 맞춰 쓰기가 실제로 읽을 수 있는 파일만 받는다 — 고른 뒤에야 못 쓰는 것을 알지 않게.
 * 같은 이름이 있으면 덮어쓰지 않고 " (2)" 를 붙인다(남이 넣은 양식을 바꾸지 않는다). 내용까지 같으면 있던 것을 돌려준다.
 */
export function addForm(fileName: string, bytes: Uint8Array, category?: string, dir = formsDir()): string {
  const name = safeSegment(basename(fileName));
  if (!isForm(name)) throw new Error("양식은 한글 파일(hwpx·hwp)이어야 합니다");
  readTemplate(extname(name).toLowerCase() === ".hwp" ? hwpToHwpx(bytes) : bytes);
  const cat = safeSegment(category ?? "") || guessCategory(name);
  mkdirSync(join(dir, cat), { recursive: true });
  const ext = extname(name);
  const stem = name.slice(0, -ext.length);
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem} (${n})${ext}`;
    const p = join(dir, cat, candidate);
    if (existsSync(p)) {
      if (Buffer.from(bytes).equals(readFileSync(p))) return `${cat}/${candidate}`;
      continue;
    }
    writeFileSync(p, bytes, { flag: "wx" });
    return `${cat}/${candidate}`;
  }
}

/** 목록에서 뺀다 — 파일은 .trash/ 로 옮겨 되살릴 수 있게 둔다 */
export function removeForm(id: string, dir = formsDir()): boolean {
  const p = resolveForm(id, dir);
  if (!p) return false;
  const to = join(dir, ".trash", `${Date.now()}_${basename(p)}`);
  mkdirSync(dirname(to), { recursive: true });
  renameSync(p, to);
  return true;
}
