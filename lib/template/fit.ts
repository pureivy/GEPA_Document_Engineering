/**
 * 양식 맞춰 쓰기 — 배치 다듬기. 글자를 바꾼 뒤 한글이 다시 나눈 줄·쪽을 재서, 담당자가 한글에서 손으로 하던 두 가지를 한다
 * (담당자 2026-11-17: "한 글자 아래로 내려간 거 자간 줄여서 한 줄로", "표가 다음 장으로 넘어가 하단 여백이 너무 많이 남는 걸
 * 표 높이를 살짝만 조정하면 앞장 빈칸으로 들어갈 수 있는 거").
 *
 * ① 끝줄 붙이기: **바꾼 문단** 가운데 끝줄에 몇 글자(빈칸 빼고 4자 이하)만 남은 문단은 자간을 한 단계씩 좁혀 윗줄로 붙인다.
 *    한도까지 좁혀도 안 되면 원래대로 둔다. 바꾸지 않은 문단은 손대지 않는다.
 * ③ 넘침 당기기: 쪽 끝 문단의 마지막 한두 줄만 다음 쪽으로 넘어가 그 쪽이 거의 비면(뒤는 새 쪽에서 시작하거나 문서 끝),
 *    앞 쪽 글 문단의 줄 간격을 조금(최대 10%p) 줄여 앞 쪽에 넣는다. 쪽 수가 줄지 않으면 원래대로 둔다.
 *    (쪽 배치 원칙 2026-10-12: "문단 끝 한두 줄만 다음 쪽으로 넘어가면 줄 간격을 줄인다")
 * ② 표 당기기: 표가 통째로 다음 쪽으로 넘어가 앞 쪽 아래가 크게(30mm 넘게) 비었고, 표 높이를 20% 안쪽으로 줄이면 들어갈 것 같으면
 *    칸 높이를 줄여 본다. 앞 쪽으로 올라오지 않으면 원래대로 둔다. 일부러 나눈 쪽(쪽 나눔)은 건드리지 않는다.
 *
 * ④ 제목 띄우기: 문서 맨 위 제목 표 바로 밑에 붙은 짧은 줄(부서·날짜)은 위에 간격을 둔다 — 줄 간격을 못 넓혀도 이것만은 한다.
 * ⑥ 제목 넘기기: 장 띠·과제 띠·□ 제목(과 그 밑 빈 줄)만 쪽 끝에 남고 본문은 다음 쪽에서 시작하면 「다음 문단과 함께」를 걸어
 *    본문과 같은 쪽으로 넘긴다. 한글이 그래도 남기면 쪽 나눔을 건다. 일부러 나눈 쪽 앞은 건드리지 않는다.
 * ⑦ 쪽 되돌리기: 원본보다 한 쪽 늘었고 늘어난 마지막 쪽이 60mm 안쪽만 찼으면 본문 줄 간격을 최대 20%p 줄여 원본 쪽 수로 되돌린다.
 * ⑤ 여백 채우기: 한 쪽짜리 문서의 아래가 10mm 넘게 비면 본문 문단의 줄 간격을 넓혀 채운다. 쪽 수가 늘면 한 단계씩 물린다.
 *    (담당자 2026-11-18: "문서 전체적으로 줄간격이 좀 더 넓으면 좋겠고, 공간이 여의치 않을 때에는 제목과 전략기획팀 그 부분만이라도")
 *
 * 줄·쪽 위치는 한글로 다시 저장한 파일의 줄 정보(hp:lineseg — textpos 는 줄 첫 글자, vertpos 는 쪽 본문 맨 위에서의 높이)로 잰다.
 * 한글이 없으면 아무것도 하지 않는다.
 */
import { unzipSync, zipSync, type Zippable } from "fflate";
import { hangulLayout } from "../hwpx/hangul";
import { paragraphText, readTemplate, type TParagraph } from "./engine";

/** 끝줄에 남은 글자가 이 이하(빈칸 빼고)면 윗줄로 붙인다 */
const SHORT_TAIL = 4;
/** 자간을 이만큼(%) 더 좁혀 본다 — 한 단계씩, 붙으면 멈춘다 */
const CONDENSE_STEPS = [-3, -6, -10];
/**
 * 줄이는 단계 — 자간(sp, %)과 장평(ratio, %). 장평은 표 칸에만 쓴다: 좁은 칸의 「일부집행」이 「일부집/행」으로 넘어가 행이 세 줄
 * 높이가 됐고, 원본 담당자는 같은 칸을 글자 폭을 좁혀 한 줄로 맞춰 두었다(2026-11-17 10월 현황 표9). 본문 글은 장평을 줄이면 티가 난다.
 */
interface Squeeze {
  sp: number;
  ratio: number;
  cellOnly?: boolean;
}
const SQUEEZE_STEPS: Squeeze[] = [...CONDENSE_STEPS.map((sp) => ({ sp, ratio: 100 })), { sp: -10, ratio: 90, cellOnly: true }, { sp: -10, ratio: 80, cellOnly: true }];
/** 넘친 쪽이 이 높이(HWPUNIT, 20mm) 이하로만 차 있으면 당긴다 */
const SPILL_MAX = 5669;
/** 줄 간격(%p)을 이만큼 줄여 본다 */
const LINE_STEPS = [5, 10];
/** 표를 당기려면 앞 쪽 아래가 이만큼(HWPUNIT, 30mm) 넘게 비어야 한다 */
const GAP_MIN = 8504;
/** 표 높이는 이만큼까지만 줄인다 */
const TABLE_MIN_SCALE = 0.8;

export interface FitResult {
  bytes: Uint8Array;
  /** 사람이 읽는 한 줄씩 */
  notes: string[];
}

interface Seg {
  textpos: number;
  vertpos: number;
  vertsize: number;
}

function segsOf(xml: string, p: TParagraph): Seg[] {
  if (!p.lineseg) return [];
  const s = xml.slice(p.lineseg[0], p.lineseg[1]);
  return [...s.matchAll(/<hp:lineseg\b([^>]*)\/>/g)].map((m) => ({
    textpos: Number(/textpos="(\d+)"/.exec(m[1])?.[1] ?? 0),
    vertpos: Number(/vertpos="(-?\d+)"/.exec(m[1])?.[1] ?? 0),
    vertsize: Number(/vertsize="(\d+)"/.exec(m[1])?.[1] ?? 0),
  }));
}

/** 한글로 다시 저장해 문단마다 줄 정보를 얻는다. 문단 수가 원본과 다르면(한글이 구조를 바꿈) undefined */
async function measure(bytes: Uint8Array): Promise<{ paras: TParagraph[]; sections: string[]; pages: number; tableDims: Record<number, { rows: number; cols: number }> } | undefined> {
  const h = await hangulLayout(bytes, { save: true, timeoutMs: 180_000 });
  if (!h?.saved) return undefined;
  const saved = readTemplate(h.saved);
  const mine = readTemplate(bytes);
  if (saved.paragraphs.length !== mine.paragraphs.length) return undefined;
  return { paras: saved.paragraphs, sections: saved.sections, pages: h.texts.length, tableDims: saved.tableDims };
}

/** 끝줄에 몇 글자만 남은 문단 번호 */
function shortTails(m: NonNullable<Awaited<ReturnType<typeof measure>>>, texts: Set<string>): number[] {
  const out: number[] = [];
  for (const p of m.paras) {
    if (p.tables.length || p.hasObject || !texts.has(paragraphText(p))) continue;
    const segs = segsOf(m.sections[p.section], p);
    if (segs.length < 2) continue;
    const text = paragraphText(p);
    const tail = text.slice(segs[segs.length - 1].textpos).replace(/\s/g, "");
    if (tail.length > 0 && tail.length <= SHORT_TAIL) out.push(p.id);
  }
  return out;
}

/** 머리(header.xml)에 자간을 delta 만큼 좁힌 글자 모양을 더하고 문단의 글자 모양을 그것으로 바꾼다 */
function condense(bytes: Uint8Array, targets: Map<number, Squeeze>): Uint8Array {
  if (!targets.size) return bytes;
  const doc = readTemplate(bytes);
  const dec = new TextDecoder();
  let header = dec.decode(doc.entries["Contents/header.xml"]);
  let nextId = Math.max(-1, ...[...header.matchAll(/<hh:charPr id="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const made = new Map<string, string>();
  const added: string[] = [];
  const cloneFor = (orig: string, q: Squeeze): string => {
    const key = `${orig}:${q.sp}:${q.ratio}`;
    const hit = made.get(key);
    if (hit) return hit;
    const m = new RegExp(`<hh:charPr id="${orig}"[\\s\\S]*?</hh:charPr>`).exec(header);
    if (!m) return orig;
    const id = String(nextId++);
    const xml = m[0]
      .replace(/<hh:charPr id="\d+"/, `<hh:charPr id="${id}"`)
      .replace(/<hh:spacing\b([^>]*)\/>/, (_, a: string) => `<hh:spacing${a.replace(/="(-?\d+)"/g, (_x, v: string) => `="${Math.max(-50, Number(v) + q.sp)}"`)}/>`)
      .replace(/<hh:ratio\b([^>]*)\/>/, (_, a: string) => (q.ratio >= 100 ? `<hh:ratio${a}/>` : `<hh:ratio${a.replace(/="(\d+)"/g, (_x, v: string) => `="${Math.max(50, Math.round((Number(v) * q.ratio) / 100))}"`)}/>`));
    added.push(xml);
    made.set(key, id);
    return id;
  };
  const sections = [...doc.sections];
  // 뒤 문단부터 바꿔 앞 문단의 위치가 흔들리지 않게
  const paras = doc.paragraphs.filter((p) => targets.has(p.id)).sort((a, b) => b.section - a.section || b.start - a.start);
  for (const p of paras) {
    const delta = targets.get(p.id)!;
    let s = sections[p.section].slice(p.start, p.end);
    s = s.replace(/charPrIDRef="(\d+)"/g, (_, id: string) => `charPrIDRef="${cloneFor(id, delta)}"`);
    if (p.lineseg) s = s.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/, "");
    sections[p.section] = sections[p.section].slice(0, p.start) + s + sections[p.section].slice(p.end);
  }
  header = header.replace(/(<hh:charProperties\b[^>]*itemCnt=")(\d+)(")/, (_, a: string, n: string, b: string) => `${a}${Number(n) + added.length}${b}`);
  header = header.replace("</hh:charProperties>", `${added.join("")}</hh:charProperties>`);
  return repack(doc.entries, doc.sectionNames, sections, header);
}

export function repack(entries: Record<string, Uint8Array>, sectionNames: string[], sections: string[], header?: string): Uint8Array {
  const enc = new TextEncoder();
  const out: Zippable = {};
  for (const [name, data] of Object.entries(entries)) {
    const si = sectionNames.indexOf(name);
    const bytes = si >= 0 ? enc.encode(sections[si]) : name === "Contents/header.xml" && header !== undefined ? enc.encode(header) : data;
    out[name] = name === "mimetype" ? [bytes, { level: 0 }] : [bytes, { level: 6 }];
  }
  return zipSync(out, { mtime: new Date("1980-01-01T00:00:00Z") });
}

/** 본문 높이(HWPUNIT) — 첫 구역의 용지 높이에서 위·아래 여백과 머리말·꼬리말을 뺀다 */
function bodyHeight(section0: string): number | undefined {
  const pp = /<hp:pagePr\b([^>]*)>[\s\S]*?<hp:margin\b([^>]*)\/>/.exec(section0);
  if (!pp) return undefined;
  const a = (s: string, k: string) => Number(new RegExp(`\\b${k}="(\\d+)"`).exec(s)?.[1] ?? NaN);
  const landscape = /landscape="NARROWLY"/.test(pp[1]);
  const h = landscape ? a(pp[1], "width") : a(pp[1], "height");
  const v = h - a(pp[2], "top") - a(pp[2], "bottom") - a(pp[2], "header") - a(pp[2], "footer");
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

/** 통째로 다음 쪽으로 넘어가 앞 쪽 아래를 크게 비운 표 문단과, 줄여야 할 비율 */
function pushedTables(m: NonNullable<Awaited<ReturnType<typeof measure>>>, done: Set<number>): { p: number; scale: number; gapMm: number }[] {
  const body = bodyHeight(m.sections[0]);
  if (!body) return [];
  const out: { p: number; scale: number; gapMm: number }[] = [];
  // 최상위 문단만 — 쪽 위치는 본문 기준이다(표 칸 안 문단은 칸 안 좌표)
  const top = m.paras.filter((p) => p.parent === undefined);
  let prevBottom = 0;
  for (let i = 0; i < top.length; i++) {
    const p = top[i];
    const segs = segsOf(m.sections[p.section], p);
    if (!segs.length) continue;
    const first = segs[0];
    const forced = /\bpageBreak="1"/.exec(m.sections[p.section].slice(p.start, p.start + 300)) !== null;
    const newPage = i > 0 && first.vertpos < prevBottom;
    if (newPage && !forced && p.tables.length && !done.has(p.id)) {
      const gap = body - prevBottom;
      const tableH = first.vertsize;
      if (gap > GAP_MIN && tableH > gap) {
        const scale = (gap - 300) / tableH;
        if (scale >= TABLE_MIN_SCALE) out.push({ p: p.id, scale, gapMm: Math.round(gap / 283.46) });
      }
    }
    const last = segs[segs.length - 1];
    prevBottom = last.vertpos + last.vertsize;
  }
  return out;
}

/** 표 문단 안 모든 칸·표 높이를 scale 배로(한글은 글이 더 필요하면 칸을 다시 늘린다), 칸 위아래 안쪽 여백은 절반으로 */
function shrinkTable(bytes: Uint8Array, pid: number, scale: number): Uint8Array {
  const doc = readTemplate(bytes);
  const p = doc.paragraphs.find((x) => x.id === pid);
  if (!p) return bytes;
  const sections = [...doc.sections];
  let s = sections[p.section].slice(p.start, p.end);
  s = s.replace(/<hp:cellSz\b([^>]*)\/>/g, (_, a: string) => `<hp:cellSz${a.replace(/height="(\d+)"/, (_x, v: string) => `height="${Math.round(Number(v) * scale)}"`)}/>`);
  s = s.replace(/<hp:sz\b([^>]*)\/>/, (_, a: string) => `<hp:sz${a.replace(/height="(\d+)"/, (_x, v: string) => `height="${Math.round(Number(v) * scale)}"`)}/>`);
  s = s.replace(/<hp:cellMargin\b([^>]*)\/>/g, (_, a: string) => `<hp:cellMargin${a.replace(/(top|bottom)="(\d+)"/g, (_x, k: string, v: string) => `${k}="${Math.round(Number(v) / 2)}"`)}/>`);
  // 표 문단과 칸 문단의 줄 정보는 지워 한글이 다시 잰다
  s = s.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, "");
  sections[p.section] = sections[p.section].slice(0, p.start) + s + sections[p.section].slice(p.end);
  return repack(doc.entries, doc.sectionNames, sections);
}

interface PagePos {
  id: number;
  startPage: number;
  endPage: number;
  bottom: number;
  forced: boolean;
}

/** 최상위 문단마다 쪽(0부터)과 마지막 줄 아래 끝 — 줄 높이 위치(vertpos)가 앞 줄보다 작아지면 새 쪽이다 */
function pageMap(m: NonNullable<Awaited<ReturnType<typeof measure>>>): PagePos[] {
  const out: PagePos[] = [];
  let page = 0, prev = 0, prevSection = 0;
  for (const p of m.paras.filter((x) => x.parent === undefined)) {
    const segs = segsOf(m.sections[p.section], p);
    const forced = /\bpageBreak="1"/.test(m.sections[p.section].slice(p.start, p.start + 300));
    if (p.section !== prevSection) {
      page++;
      prev = 0;
      prevSection = p.section;
    }
    if (!segs.length) continue;
    if (segs[0].vertpos < prev || (forced && out.length)) page++;
    const startPage = page;
    for (let i = 1; i < segs.length; i++) if (segs[i].vertpos < segs[i - 1].vertpos) page++;
    const last = segs[segs.length - 1];
    prev = last.vertpos + last.vertsize;
    out.push({ id: p.id, startPage, endPage: page, bottom: prev, forced });
  }
  return out;
}

/**
 * 거의 빈 채로 끝난 쪽 — 앞 쪽에서 한두 줄(문단의 꼬리든, 한 줄짜리 문단 하나든)만 넘어와 20mm 안쪽만 찼고, 다음 내용은
 * 새 쪽(쪽 나눔·새 구역)에서 시작하거나 문서가 끝난다. 그 앞 쪽의 글 문단들을 돌려준다.
 * 2026-11-17 경영목표: 한 줄짜리 문단 「- 현장 중심의 찾아가는 서비스…」가 통째로 12쪽에 넘어가 12쪽이 한 줄로 끝났다 —
 * 처음 조건(문단 꼬리만)은 이것을 못 잡았다.
 */
function spills(m: NonNullable<Awaited<ReturnType<typeof measure>>>): { page: number; ids: number[] }[] {
  const pos = pageMap(m);
  const sectionOf = (id: number) => m.paras.find((x) => x.id === id)?.section ?? 0;
  const out: { page: number; ids: number[] }[] = [];
  const last = Math.max(0, ...pos.map((q) => q.endPage));
  for (let pg = 1; pg <= last; pg++) {
    const on = pos.filter((q) => q.endPage === pg);
    if (!on.length || pos.some((q) => q.startPage === pg && q.endPage > pg)) continue;
    // 이 쪽에서 시작한 문단 중 일부러 새 쪽을 연 것(쪽 나눔)이 있으면 그 쪽은 원래 짧게 끝나는 자리다
    if (on.some((q) => q.startPage === pg && q.forced)) continue;
    const bottom = Math.max(...on.map((q) => q.bottom));
    if (bottom > SPILL_MAX) continue;
    const tail = on[on.length - 1];
    const next = pos.find((q) => q.startPage === pg + 1);
    if (next && !next.forced && sectionOf(next.id) === sectionOf(tail.id)) continue;
    const ids = pos
      .filter((q) => q.startPage === pg - 1)
      .map((q) => m.paras.find((x) => x.id === q.id)!)
      .filter((p) => !p.tables.length && !p.hasObject)
      .map((p) => p.id);
    if (ids.length) out.push({ page: pg, ids });
  }
  return out;
}

/** 문단들의 줄 간격(PERCENT)을 dec %p 줄인 문단 모양을 머리에 더하고 그 문단들이 쓰게 한다 */
function tightenLines(bytes: Uint8Array, ids: number[], dec: number): Uint8Array {
  const doc = readTemplate(bytes);
  let header = new TextDecoder().decode(doc.entries["Contents/header.xml"]);
  let nextId = Math.max(-1, ...[...header.matchAll(/<hh:paraPr id="(\d+)"/g)].map((x) => Number(x[1]))) + 1;
  const made = new Map<string, string>();
  const added: string[] = [];
  const cloneFor = (orig: string): string => {
    const hit = made.get(orig);
    if (hit) return hit;
    const m = new RegExp(`<hh:paraPr id="${orig}"[\\s\\S]*?</hh:paraPr>`).exec(header);
    if (!m || !/<hh:lineSpacing type="PERCENT"/.test(m[0])) return orig;
    const id = String(nextId++);
    added.push(m[0].replace(/<hh:paraPr id="\d+"/, `<hh:paraPr id="${id}"`).replace(/(<hh:lineSpacing type="PERCENT" value=")(\d+)/g, (_, a: string, v: string) => `${a}${Math.max(100, Number(v) - dec)}`));
    made.set(orig, id);
    return id;
  };
  const sections = [...doc.sections];
  const want = new Set(ids);
  for (const p of doc.paragraphs.filter((x) => want.has(x.id)).sort((a, b) => b.section - a.section || b.start - a.start)) {
    let s = sections[p.section].slice(p.start, p.end);
    if (p.lineseg) s = s.slice(0, p.lineseg[0] - p.start) + s.slice(p.lineseg[1] - p.start);
    s = s.replace(/^(<hp:p\b[^>]*?paraPrIDRef=")(\d+)/, (_, a: string, id: string) => `${a}${cloneFor(id)}`);
    sections[p.section] = sections[p.section].slice(0, p.start) + s + sections[p.section].slice(p.end);
  }
  if (!added.length) return bytes;
  header = header.replace(/(<hh:paraProperties\b[^>]*itemCnt=")(\d+)(")/, (_, a: string, n: string, b: string) => `${a}${Number(n) + added.length}${b}`);
  header = header.replace("</hh:paraProperties>", `${added.join("")}</hh:paraProperties>`);
  return repack(doc.entries, doc.sectionNames, sections, header);
}

/** ⑦ 쪽 되돌리기: 늘어난 마지막 쪽이 이만큼(HWPUNIT, 60mm) 안쪽만 찼을 때, 줄여 볼 줄 간격(%p) */
const PULLBACK_MAX = 17010;
const PULLBACK_STEPS = [10, 15, 20];

/** 넓혀 볼 줄 간격(%p) — 큰 것부터, 쪽이 늘지 않는 첫 단계를 쓴다 */
const WIDEN_STEPS = [30, 20, 15, 10, 5];
/** 한 쪽 문서의 아래가 이만큼(HWPUNIT, 10mm) 넘게 비면 넓힌다 */
const FILL_MIN = 2835;
/** 제목 표와 그 밑 줄 사이 간격(HWPUNIT, 약 3mm) */
const TITLE_GAP = 850;

/** 문서 맨 위 제목 표 바로 밑의 짧은 줄(부서·날짜) — 위 간격이 거의 없을 때만 */
function titleFollower(m: NonNullable<Awaited<ReturnType<typeof measure>>>): number | undefined {
  const top = m.paras.filter((p) => p.parent === undefined);
  const ti = top.slice(0, 3).findIndex((p) => p.tables.length > 0);
  if (ti < 0) return undefined;
  const title = top[ti];
  const next = top.slice(ti + 1).find((p) => paragraphText(p).trim() !== "" || p.tables.length);
  if (!next || next.tables.length || paragraphText(next).trim().length > 20) return undefined;
  // 사이에 띄움 줄이 이미 있으면 둘 필요 없다
  if (top.indexOf(next) !== ti + 1) return undefined;
  const xml = m.sections[next.section];
  const segsT = segsOf(m.sections[title.section], title);
  const segsN = segsOf(xml, next);
  if (!segsT.length || !segsN.length) return undefined;
  const gap = segsN[0].vertpos - (segsT[segsT.length - 1].vertpos + segsT[segsT.length - 1].vertsize);
  return gap < TITLE_GAP ? next.id : undefined;
}

/** 쪽마다 맨 아래 문단의 아래 끝 — 마지막 쪽 */
function lastPageFree(m: NonNullable<Awaited<ReturnType<typeof measure>>>): number | undefined {
  const body = bodyHeight(m.sections[0]);
  const pos = pageMap(m);
  if (!body || !pos.length) return undefined;
  const last = Math.max(...pos.map((q) => q.endPage));
  return body - Math.max(...pos.filter((q) => q.endPage === last).map((q) => q.bottom));
}

/** 문단 모양을 본떠 위 간격(prev)을 gap 으로 둔 새 모양을 쓰게 한다 */
function spaceBefore(bytes: Uint8Array, id: number, gap: number): Uint8Array {
  const doc = readTemplate(bytes);
  const p = doc.paragraphs.find((x) => x.id === id);
  if (!p) return bytes;
  let header = new TextDecoder().decode(doc.entries["Contents/header.xml"]);
  const sections = [...doc.sections];
  let s = sections[p.section].slice(p.start, p.end);
  const orig = /^<hp:p\b[^>]*?paraPrIDRef="(\d+)"/.exec(s)?.[1];
  const m = orig ? new RegExp(`<hh:paraPr id="${orig}"[\\s\\S]*?</hh:paraPr>`).exec(header) : null;
  if (!m) return bytes;
  const nid = String(Math.max(-1, ...[...header.matchAll(/<hh:paraPr id="(\d+)"/g)].map((x) => Number(x[1]))) + 1);
  const xml = m[0].replace(/<hh:paraPr id="\d+"/, `<hh:paraPr id="${nid}"`).replace(/<hc:prev value="\d+"/g, `<hc:prev value="${gap}"`);
  if (p.lineseg) s = s.slice(0, p.lineseg[0] - p.start) + s.slice(p.lineseg[1] - p.start);
  s = s.replace(/^(<hp:p\b[^>]*?paraPrIDRef=")\d+/, `$1${nid}`);
  sections[p.section] = sections[p.section].slice(0, p.start) + s + sections[p.section].slice(p.end);
  header = header.replace(/(<hh:paraProperties\b[^>]*itemCnt=")(\d+)(")/, (_, a: string, n: string, b: string) => `${a}${Number(n) + 1}${b}`);
  header = header.replace("</hh:paraProperties>", `${xml}</hh:paraProperties>`);
  return repack(doc.entries, doc.sectionNames, sections, header);
}

/** 제목 줄로 보는 길이(빈칸 빼고) */
const HEADING_MAX = 40;
/**
 * 장·절·과제 글머리 — Ⅰ, ①, 󰊱(한글 사설 영역 글머리, U+F0000 이후), □ ■ ◆ ◇ ❖, 1. 가.
 * 기호 글꼴의 ❍(U+F06D 등 BMP 사용자 영역)는 본문 글머리라 넣지 않는다 — 넣으면 짧은 ❍ 줄이 모두 제목이 된다.
 */
const HEADING_GLYPH = /^[\s　]*(?:[Ⅰ-Ⅻ]|[①-⑳]|[\u{F0000}-\u{10FFFD}]|[□■◆◇❖]|\d{1,2}\.\s|[가-하]\.\s)/u;
/** 표·그림 제목 「<네이버스마트플레이스>」 — 아래 표와 떨어지면 안 된다(2026-12-02: 제목만 1쪽 끝에 남고 표는 2쪽) */
const CAPTION = /^[\s　]*[<〈＜《][^<>〈〉＜＞《》]{1,40}[>〉＞》][\s　]*$/u;

export type ParaKind = "heading" | "blank" | "body";

/** 최상위 문단의 종류 — 제목(짧은 글머리 줄·한 행짜리 짧은 표), 빈 줄, 내용 */
function kindOf(doc: { paras: TParagraph[]; tableDims: Record<number, { rows: number; cols: number }> }, p: TParagraph): ParaKind {
  if (p.tables.length === 1 && !p.hasObject) {
    const dims = doc.tableDims[p.tables[0]];
    const inner = doc.paras.filter((x) => x.parent === p.id).map(paragraphText).join(" ").replace(/\s+/g, " ").trim();
    return dims?.rows === 1 && inner.length > 0 && inner.length <= 60 ? "heading" : "body";
  }
  if (p.tables.length || p.hasObject) return "body";
  const t = paragraphText(p).trim();
  if (!t) return "blank";
  return (t.replace(/\s/g, "").length <= HEADING_MAX && HEADING_GLYPH.test(t)) || CAPTION.test(t) ? "heading" : "body";
}

export interface OrphanInput {
  id: number;
  section: number;
  startPage: number;
  endPage: number;
  forced: boolean;
  kind: ParaKind;
}

/**
 * 쪽 끝에 홀로 남은 제목 묶음 — 묶음 첫 문단 번호와 묶음 문단들. 제목(과 그 아래 빈 줄)이 쪽 맨 끝에 있고 다음 내용은
 * 일부러 끊지 않았는데(쪽 나눔·새 구역 아님) 다음 쪽에서 시작하는 경우. 장 띠 + 과제 띠처럼 제목이 겹쳐 있으면 맨 앞 제목부터 묶는다.
 * 묶음이 이미 쪽 맨 위에서 시작했으면(한 쪽이 제목뿐) 넘겨도 소용없으니 뺀다.
 */
export function orphanHeadings(pos: OrphanInput[]): { first: number; ids: number[] }[] {
  const out: { first: number; ids: number[] }[] = [];
  for (let i = 0; i < pos.length; i++) {
    if (pos[i].kind !== "heading") continue;
    let j = i + 1;
    while (j < pos.length && pos[j].kind === "blank" && pos[j].startPage === pos[i].endPage) j++;
    const next = pos[j];
    if (!next || next.kind === "heading" || next.forced || next.section !== pos[i].section || next.startPage <= pos[i].endPage) continue;
    // 위로 올라가며 같은 쪽의 제목·빈 줄을 묶는다
    let s = i;
    while (s > 0 && pos[s - 1].endPage === pos[i].startPage && (pos[s - 1].kind === "heading" || pos[s - 1].kind === "blank")) s--;
    while (s < i && pos[s].kind === "blank") s++;
    const atTop = s === 0 || pos[s - 1].endPage < pos[s].startPage || pos[s].forced;
    if (atTop) continue;
    out.push({ first: pos[s].id, ids: pos.slice(s, j).map((q) => q.id) });
  }
  return out;
}

function orphansOf(m: NonNullable<Awaited<ReturnType<typeof measure>>>): { first: number; ids: number[] }[] {
  const byId = new Map(m.paras.map((p) => [p.id, p]));
  return orphanHeadings(pageMap(m).map((q) => ({ ...q, section: byId.get(q.id)!.section, kind: kindOf(m, byId.get(q.id)!) })));
}

/** 문단들에 「다음 문단과 함께」를 건 문단 모양을 머리에 더해 쓰게 한다(breakAt 문단에는 쪽 나눔도) */
function keepTogether(bytes: Uint8Array, ids: number[], breakAt?: number): Uint8Array {
  const doc = readTemplate(bytes);
  let header = new TextDecoder().decode(doc.entries["Contents/header.xml"]);
  let nextId = Math.max(-1, ...[...header.matchAll(/<hh:paraPr id="(\d+)"/g)].map((x) => Number(x[1]))) + 1;
  const made = new Map<string, string>();
  const added: string[] = [];
  const cloneFor = (orig: string): string => {
    const hit = made.get(orig);
    if (hit) return hit;
    const m = new RegExp(`<hh:paraPr id="${orig}"[\\s\\S]*?</hh:paraPr>`).exec(header);
    if (!m || !/<hh:breakSetting\b/.test(m[0])) return orig;
    if (/keepWithNext="1"/.test(m[0])) return orig;
    const id = String(nextId++);
    added.push(m[0].replace(/<hh:paraPr id="\d+"/, `<hh:paraPr id="${id}"`).replace(/(<hh:breakSetting\b[^>]*?)keepWithNext="0"/, `$1keepWithNext="1"`));
    made.set(orig, id);
    return id;
  };
  const sections = [...doc.sections];
  const want = new Set(ids);
  for (const p of doc.paragraphs.filter((x) => want.has(x.id)).sort((a, b) => b.section - a.section || b.start - a.start)) {
    let s = sections[p.section].slice(p.start, p.end);
    if (p.lineseg) s = s.slice(0, p.lineseg[0] - p.start) + s.slice(p.lineseg[1] - p.start);
    s = s.replace(/^(<hp:p\b[^>]*?paraPrIDRef=")(\d+)/, (_, a: string, id: string) => `${a}${cloneFor(id)}`);
    if (p.id === breakAt) s = s.replace(/^(<hp:p\b[^>]*?)pageBreak="0"/, `$1pageBreak="1"`);
    sections[p.section] = sections[p.section].slice(0, p.start) + s + sections[p.section].slice(p.end);
  }
  if (added.length) {
    header = header.replace(/(<hh:paraProperties\b[^>]*itemCnt=")(\d+)(")/, (_, a: string, n: string, b: string) => `${a}${Number(n) + added.length}${b}`);
    header = header.replace("</hh:paraProperties>", `${added.join("")}</hh:paraProperties>`);
  }
  return repack(doc.entries, doc.sectionNames, sections, header);
}

/**
 * 배치 다듬기. changed = 바꾸거나 넣은 문단의 글 — 넣은 문단 때문에 결과 파일의 문단 번호는 원본과 달라지므로 글로 찾는다.
 * 같은 글이 바꾸지 않은 문단에도 있으면 그 문단도 함께 맞춰지지만, 모양(자간)만 바뀌고 글자는 그대로다.
 */
export async function fitTemplateLayout(bytes: Uint8Array, changed: Set<string>, opts: { basePages?: number | null } = {}): Promise<FitResult> {
  const notes: string[] = [];
  let cur = bytes;
  let m = await measure(cur);
  if (!m) return { bytes, notes };
  const first = m;
  const label = (id: number) => {
    const p = first.paras.find((x) => x.id === id);
    // 표만 든 문단(제목 상자)은 칸 안 글로 부른다
    const own = p ? paragraphText(p).trim() : "";
    const t = (own || first.paras.filter((x) => x.parent === id).map(paragraphText).join(" ")).trim().replace(/\s+/g, " ");
    return t ? `「${t.slice(0, 18)}${t.length > 18 ? "…" : ""}」` : `문단 ${id}`;
  };

  // ① 끝줄 붙이기 — 자간을 한 단계씩 좁히고, 표 칸은 그래도 안 되면 장평(글자 폭)까지 줄인다
  const isCell = new Set(m.paras.filter((p) => p.cell).map((p) => p.id));
  let bad = shortTails(m, changed);
  const level = new Map<number, Squeeze>();
  for (const step of SQUEEZE_STEPS) {
    const todo = bad.filter((id) => !step.cellOnly || isCell.has(id));
    if (!todo.length) continue;
    for (const id of todo) level.set(id, step);
    const trial = condense(bytes, level);
    const mm = await measure(trial);
    if (!mm) break;
    cur = trial;
    m = mm;
    bad = shortTails(m, changed);
  }
  // 한도까지 줄여도 안 붙은 문단은 원래대로
  if (bad.length) {
    for (const id of bad) level.delete(id);
    const trial = condense(bytes, level);
    const mm = await measure(trial);
    if (mm) {
      cur = trial;
      m = mm;
    }
    notes.push(`끝줄 붙이기 못 함(자간 -10%, 표 칸은 장평 80%까지): ${[...new Set(bad.map(label))].join(", ")} — 글을 줄이면 한 줄로 붙습니다`);
  }
  if (level.size) {
    // 같은 글(표의 「일부집행」 같은 칸)이 수십 번 나오면 묶어 센다
    const groups = new Map<string, number>();
    for (const [id, s] of level) {
      const k = `${label(id)} 자간 ${s.sp}%${s.ratio < 100 ? `·장평 ${s.ratio}%` : ""}`;
      groups.set(k, (groups.get(k) ?? 0) + 1);
    }
    notes.push(`끝줄 붙이기 ${level.size}곳: ${[...groups.entries()].map(([k, n]) => (n > 1 ? `${k}(${n}곳)` : k)).join(", ")}`);
  }

  // ② 표 당기기 — 한 번에 하나씩(앞 표를 당기면 뒤 쪽 배치가 달라진다)
  const tried = new Set<number>();
  for (let round = 0; round < 3; round++) {
    const cand = pushedTables(m, tried)[0];
    if (!cand) break;
    tried.add(cand.p);
    const trial = shrinkTable(cur, cand.p, cand.scale);
    const mm = await measure(trial);
    if (!mm) break;
    const moved = !pushedTables(mm, new Set()).some((c) => c.p === cand.p) && mm.pages <= m.pages;
    const stillTop = (() => {
      const p = mm.paras.find((x) => x.id === cand.p);
      const segs = p ? segsOf(mm.sections[p.section], p) : [];
      return segs.length ? segs[0].vertpos === 0 : true;
    })();
    if (moved && !stillTop) {
      cur = trial;
      m = mm;
      notes.push(`표 당기기: ${label(cand.p + 1)} 표의 높이를 ${Math.round(cand.scale * 100)}%로 줄여 앞 쪽 빈칸(${cand.gapMm}mm)으로 올림`);
    } else notes.push(`표 당기기 못 함: ${label(cand.p + 1)} 표는 높이를 ${Math.round(cand.scale * 100)}%로 줄여도 앞 쪽에 들어가지 않아 그대로 둠`);
  }

  // ③ 넘침 당기기 — 앞 쪽에서 한두 줄만 넘어와 거의 빈 쪽
  const pulled = new Set<number>();
  for (let round = 0; round < 3; round++) {
    const sp = spills(m).find((x) => !pulled.has(x.page));
    if (!sp) break;
    pulled.add(sp.page);
    let ok = false;
    for (const dec of LINE_STEPS) {
      const trial = tightenLines(cur, sp.ids, dec);
      const mm = await measure(trial);
      if (mm && mm.pages < m.pages) {
        cur = trial;
        m = mm;
        ok = true;
        notes.push(`넘침 당기기: ${sp.page + 1}쪽으로 넘어간 줄을 앞 쪽에 넣음(그 쪽 문단 ${sp.ids.length}개 줄 간격 -${dec}%p)`);
        break;
      }
    }
    if (!ok) notes.push(`넘침 당기기 못 함: ${sp.page + 1}쪽으로 넘어간 줄은 줄 간격을 ${LINE_STEPS[LINE_STEPS.length - 1]}%p 줄여도 앞 쪽에 들어가지 않음 — 문장을 줄이면 들어갑니다`);
  }

  // ④ 제목 띄우기 — 쪽이 늘지 않을 때만(늘면 글을 줄여야 한다)
  const tf = titleFollower(m);
  if (tf !== undefined) {
    const trial = spaceBefore(cur, tf, TITLE_GAP);
    const mm = await measure(trial);
    if (mm && mm.pages <= m.pages) {
      cur = trial;
      m = mm;
      notes.push(`제목 띄우기: 제목 밑 ${label(tf)} 위에 간격(약 3mm)`);
    } else notes.push(`제목 띄우기 못 함: 제목 밑 ${label(tf)} 위에 간격을 두면 쪽이 늘어남`);
  }

  // ⑥ 홀로 남은 제목 넘기기 — 장 띠·과제 띠·□ 제목이 쪽 끝에 남고 본문은 다음 쪽에서 시작하면(2026-11-27 AX 계획 장 제목 상자)
  // 원본에 「다음 문단과 함께」가 없으면 글이 길어지며 생긴다. 먼저 그것을 걸어 한글이 넘기게 하고(담당자가 나중에 한글에서 고쳐도
  // 지켜진다), 그래도 남으면 묶음 첫 문단에 쪽 나눔을 건다.
  const orphans = orphansOf(m);
  if (orphans.length) {
    const ids = orphans.flatMap((o) => o.ids);
    const names = orphans.map((o) => label(o.first)).join(", ");
    let trial = keepTogether(cur, ids);
    let mm = await measure(trial);
    let how = "다음 문단과 함께";
    const left = mm ? orphansOf(mm).filter((o) => orphans.some((x) => x.first === o.first)) : orphans;
    if (mm && left.length) {
      // 한글이 지키지 않은 묶음만 쪽 나눔으로
      let t2 = trial;
      for (const o of left) t2 = keepTogether(t2, [o.first], o.first);
      const m2 = await measure(t2);
      if (m2) {
        trial = t2;
        mm = m2;
        how = "다음 문단과 함께·쪽 나눔";
      }
    }
    if (mm && !orphansOf(mm).some((o) => orphans.some((x) => x.first === o.first))) {
      cur = trial;
      m = mm;
      notes.push(`제목 넘기기: 쪽 끝에 홀로 남은 ${names} 을 본문과 같은 쪽으로(${how})`);
    } else notes.push(`제목 넘기기 못 함: ${names} 이 쪽 끝에 홀로 남음 — 앞 쪽 글을 줄이거나 제목 앞에서 쪽을 나누면 됩니다`);
  }

  // ⑦ 쪽 되돌리기 — 원본보다 한 쪽 늘었고 늘어난 마지막 쪽에 조금(표 제목과 작은 표 등)만 넘어왔으면, 본문 줄 간격을 줄여
  // 원본 쪽 수로 되돌린다(2026-12-02 소상공인 한 장 양식 → 중소기업 AX: 과제가 하나 늘어 마지막 표만 2쪽으로 넘어감).
  // ③ 은 문단 꼬리 한두 줄만 다룬다. 쪽 수가 줄지 않으면 원래대로 둔다
  if (opts.basePages && m.pages === opts.basePages + 1) {
    const pos = pageMap(m);
    const lastPg = Math.max(0, ...pos.map((q) => q.endPage));
    const bottom = Math.max(0, ...pos.filter((q) => q.endPage === lastPg).map((q) => q.bottom));
    const forced = pos.some((q) => q.startPage === lastPg && q.forced);
    if (!forced && bottom <= PULLBACK_MAX) {
      const ids = m.paras.filter((p) => p.parent === undefined && !p.tables.length && !p.hasObject && paragraphText(p).trim()).map((p) => p.id);
      let ok = false;
      for (const dec of PULLBACK_STEPS) {
        const trial = tightenLines(cur, ids, dec);
        const mm = await measure(trial);
        if (mm && mm.pages < m.pages) {
          cur = trial;
          m = mm;
          ok = true;
          notes.push(`쪽 되돌리기: ${lastPg + 1}쪽으로 넘어간 ${Math.round(bottom / 283.5)}mm 를 앞으로 당겨 원본처럼 ${m.pages}쪽(본문 줄 간격 -${dec}%p)`);
          break;
        }
      }
      if (!ok) notes.push(`쪽 되돌리기 못 함: 원본 ${opts.basePages}쪽인데 ${lastPg + 1}쪽으로 넘어간 부분이 줄 간격을 ${PULLBACK_STEPS[PULLBACK_STEPS.length - 1]}%p 줄여도 들어가지 않음 — 줄 수를 줄이면 들어갑니다`);
    }
  }

  // ⑤ 여백 채우기 — 한 쪽 문서만(여러 쪽은 줄 간격을 넓히면 쪽 넘김 자리가 흔들린다)
  const free = m.pages === 1 ? lastPageFree(m) : undefined;
  if (free !== undefined && free > FILL_MIN) {
    const ids = m.paras.filter((p) => p.parent === undefined && !p.tables.length && !p.hasObject).map((p) => p.id);
    for (const inc of WIDEN_STEPS) {
      const trial = tightenLines(cur, ids, -inc);
      const mm = await measure(trial);
      if (!mm || mm.pages > m.pages) continue;
      const left = lastPageFree(mm);
      if (left === undefined || left < 0) continue;
      cur = trial;
      m = mm;
      notes.push(`여백 채우기: 아래 빈칸 ${Math.round(free / 283.5)}mm → ${Math.round(left / 283.5)}mm(본문 줄 간격 +${inc}%p)`);
      break;
    }
  }
  return { bytes: cur, notes };
}

/** 시험용 — zip 안 header 글자 */
export function headerOf(bytes: Uint8Array): string {
  return new TextDecoder().decode(unzipSync(bytes)["Contents/header.xml"]);
}
