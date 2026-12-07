/** 사업계획서 writer: DocModel(plan) → paragraphs using the file-5 house geometry. */
import { el, findAll, childrenNamed, type XmlNode } from "../xml";
import type { PlanDoc, Block } from "../../docmodel/schema";
import { inlineText } from "../../docmodel/schema";
import { WriterContext } from "./context";
import { emitBlank, emitImage, emitPara, emitPhotos, emitTable, splitInlinesByNewline, type FamilyStyle } from "./common";
import { table, cellInteriorWidth } from "../emit/table";
import { loadGeometry, cloneFragment, setCellText } from "../geometry";
import { procedureFlow } from "./notice";
import { approvalLineFor } from "../../org";

const NAVY = "#003366";
const CHIP_FILL = "#DFE6F7";

/** 문단 위 간격 (user, 2026-09-16): □ 10pt / ㅇ 5pt / 나머지 3pt; 장 제목 밴드 20pt (쪽 처음이면 0) */
const PLAN_SPACE_BEFORE = { body1: 1000, body2: 500, other: 300 };
const CHAPTER_SPACE_BEFORE = 2000;

export function planStyle(doc: PlanDoc): FamilyStyle {
  if (doc.meta.house === "bumpis") {
    // 범정부오피스(행정안전부 표준 보고서 서식) — docs/design-system/bumpis.md §2
    return {
      bodyPt: 15,
      bodyLineSpacing: doc.meta.lineSpacing ?? 160,
      body1Bold: false,
      body1Font: "heading",
      body1Pt: 16,
      notePt: 12,
      noteFont: "table",
      tableHeaderFill: "#DFE6F7",
      tableFontPt: 11,
      tableHeaderRuleMm: 0.5,
      hangingIndent: true,
      indentFamily: "notice",
      ladder: doc.meta.ladder,
      spaceBefore: PLAN_SPACE_BEFORE,
      boldLeadingLabel: true,
      glyphMap: { "ㅇ": "○", "◦": "○" },
      numericRight: true,
    };
  }
  // 기본(GEPA) 프로필도 글꼴·크기·표 서식은 범피스 1100일차 매뉴얼을 따른다(user, 2026-09-16):
  // □ HY헤드라인M 16, ○ 휴먼명조 15, ※/* 맑은 고딕 12, 표 맑은 고딕 + 연파랑 머리글 + (표 선은 2026-12-07 부터 모두 0.12mm·좌우 투명 — common.ts evenRules), 아래 여백 10mm.
  // 표지(결재란·사업명 상자·로고)·장 밴드·절 칩·목적 박스는 GEPA 참고 문서 모양을 유지한다.
  return {
    bodyPt: 13, // user 2026-09-16: 본문(○ - ·) 13pt (14 → 13)
    bodyLineSpacing: doc.meta.lineSpacing ?? 160,
    body1Bold: false,
    body1Font: "heading",
    body1Pt: 16,
    notePt: 12,
    noteFont: "table",
    tableHeaderFill: "#DFE6F7",
    tableFontPt: 11,
    tableHeaderRuleMm: 0.5,
    hangingIndent: true,
    ladder: doc.meta.ladder,
    spaceBefore: PLAN_SPACE_BEFORE,
    boldLeadingLabel: true,
    glyphMap: { "ㅇ": "○", "◦": "○" },
    // 금액 칸(10,000,000 등)은 오른쪽 정렬 — 왼쪽에 붙으면 자릿수가 어긋나 읽기 어렵다(담당자 2026-10-06)
    numericRight: true,
  };
}

export function writePlan(ctx: WriterContext, doc: PlanDoc): XmlNode[] {
  const out: XmlNode[] = [];
  const fs = planStyle(doc);
  const bumpis = doc.meta.house === "bumpis";
  let chipNo = 0;
  let subHeading_n = 0;
  let lastWasCover = false;
  for (const b of doc.blocks) {
    if (b.k === "sectionChip" && bumpis && !/^\d+$/.test(b.label)) chipNo++;
    if (b.k !== "chapterBand" && b.k !== "pageBreak" && b.k !== "blank") lastWasCover = b.k === "coverTitle" || b.k === "approvalBlock";
    switch (b.k) {
      case "approvalBlock":
        if (bumpis && !hasApprovalMeta(doc)) break; // 범정부 1쪽 보고서: 결재란 없이 제목 상자
        out.push(...approvalBlock(ctx, doc));
        break;
      case "coverTitle":
        out.push(...(bumpis ? boxedTitle(ctx, b) : coverTitle(ctx, fs, b)));
        // 본문 첫 쪽 맨 위의 제목 한 줄 — 표지가 남긴 쪽 나눔을 이 문단이 받아 새 쪽 첫 줄이 된다
        if (doc.meta.본문제목 && !bumpis) out.push(bodyTitle(ctx, inlineText(b.inlines).replace(/\n/g, " ")));
        break;
      case "chapterBand":
        // 문단 위 20pt, but 0 when the band opens a page (after a page break or as the first body block)
        out.push(chapterBand(ctx, b.numeral, b.title, ctx.pendingPageBreak || out.length === 0 || lastWasCover ? 0 : CHAPTER_SPACE_BEFORE));
        break;
      case "sectionChip":
        if (!bumpis && (doc.meta.절제목 ?? (doc.meta.본문제목 ? "번호" : "칩")) === "번호") {
          subHeading_n++;
          out.push(numberedSubHeading(ctx, /^\d+$/.test(b.label) ? Number(b.label) : subHeading_n, b.title));
          break;
        }
        out.push(bumpis ? numberedChip(ctx, /^\d+$/.test(b.label) ? b.label : String(chipNo), b.title) : sectionChip(ctx, b.label, b.title));
        break;
      case "summaryBox":
        out.push(bumpis ? textBox(ctx, b, fs.bodyPt) : summaryBox(ctx, b, fs.bodyPt));
        break;
      case "procedureFlow":
        out.push(...procedureFlow(ctx, b));
        break;
      case "para":
        out.push(emitPara(ctx, fs, b));
        break;
      case "blank":
        out.push(emitBlank(ctx, fs, b.role === "blankSmall"));
        break;
      case "pageBreak":
        ctx.pendingPageBreak = true;
        break;
      case "image": {
        const n = emitImage(ctx, fs, b);
        if (n) out.push(n);
        break;
      }
      case "table":
        out.push(...emitTable(ctx, fs, b));
        break;
      case "photos":
        out.push(...emitPhotos(ctx, fs, b));
        break;

      case "attachmentList": {
        const r = ctx.roleOr("body1", { para: { align: "JUSTIFY", lineSpacing: fs.bodyLineSpacing }, char: { font: "body", pt: fs.bodyPt } });
        b.items.forEach((it, i) => {
          const text = (i === 0 ? `붙임  ${it}` : `      ${it}`) + (i === b.items.length - 1 ? "  끝." : "");
          out.push(ctx.para({ paraPr: r.paraPr, runs: [{ charPr: ctx.reg.charPr({ font: "body", pt: fs.bodyPt }), text }], vertsize: fs.bodyPt * 100, lineSpacing: fs.bodyLineSpacing }));
        });
        break;
      }
      default:
        ctx.warnings.push({ blockId: b.id, message: `block kind "${b.k}" is not supported in 사업계획서; skipped` });
    }
  }
  return out;
}

// ---- 결재란 (cloned from the reference: 1×2 logo table + 12×11 approval grid) ----------


function approvalBlock(ctx: WriterContext, doc: PlanDoc): XmlNode[] {
  const out: XmlNode[] = [];
  const m = doc.meta;
  const logo = loadGeometry(ctx.tpl.dir, "t00");
  const grid = loadGeometry(ctx.tpl.dir, "t01");
  if (!logo || !grid) {
    ctx.warnings.push({ message: "plan template geometry t00/t01 missing; approval block skipped" });
    return out;
  }
  const logoP = cloneFragment(logo, ctx.ids);
  const gridP = cloneFragment(grid, ctx.ids);
  const a = m.결재 ?? {};
  const year = m.연도 ?? String(new Date().getFullYear());
  setCellText(gridP, 0, 1, m.등록번호 ?? `${m.부서 ?? "경영기획팀"}-`);
  setCellText(gridP, 1, 1, a.등록일자 ?? `${year}. . .`);
  setCellText(gridP, 4, 1, a.결재일자 ?? `${year}. . .`);
  setCellText(gridP, 7, 1, a.공개구분 ?? "공개");
  // signer labels (row 0, cols 3,5,6,8,10) — 기본 결재라인 담당 → 팀장 → 실장 → 본부장 → 원장 (user 2026-09-16);
  // `결재.라인` 으로 바꿀 수 있다(예: 북부지소 문서는 [담당, 지소장, 단장, 본부장, 원장])
  // (lib/org.ts: 경영기획실 담당→팀장→실장→원장, 지역산업지원단 담당→지소장→단장→본부장→원장 …). A 4-step line
  // leaves the last signer column blank — the reference grid has five signer columns.
  const line = a.라인?.length ? a.라인 : approvalLineFor(m.부서);
  const slots = [3, 5, 6, 8, 10];
  const labels: [number, string | undefined][] = slots.map((col, i) => [col, i === 0 && line[0]?.length === 2 ? `${line[0][0]}  ${line[0][1]}` : (line[i] ?? "")]);
  for (const [col, text] of labels) setCellText(gridP, 0, col, text ?? ""); // "" blanks the unused 5th column of a 4-step line
  // signer names go in the signature row (row 2)
  // names by 직위 (결재.담당/팀장/실장/본부장/원장/지소장/단장) matched to the line's slots
  const byTitle: Record<string, string | undefined> = { 담당: a.담당, 팀장: a.팀장, 실장: a.실장, 본부장: a.본부장, 원장: a.원장, 지소장: a.지소장, 단장: a.단장 };
  const names: [number, string | undefined][] = slots.map((col, i) => [col, line[i] ? byTitle[line[i]] : undefined]);
  for (const [col, name] of names) setCellText(gridP, 2, col, name ?? "");
  setCellText(gridP, 8, 4, a.협조 ?? "");
  out.push(logoP, gridP);
  return out;
}

/**
 * 표지 (user, 2026-09-16): 결재란 아래 4줄 여백 → 참고 문서의 제목 상자(그룹 도형: 주황 꺾쇠·파란 밑줄 그림 +
 * 제목 글상자)를 복제해 사업명을 넣고 → 12줄 여백 → 하단 GEPA 로고(참고 문서 para 19). 요약 칩은 쓰지 않는다.
 * geometry 조각이 없으면 예전 방식(가운데 정렬 제목 문단)으로 떨어진다.
 */
function coverTitle(ctx: WriterContext, fs: FamilyStyle, b: Extract<Block, { k: "coverTitle" }>): XmlNode[] {
  const out: XmlNode[] = [];
  const titleFrag = loadGeometry(ctx.tpl.dir, "cover-title");
  const logoFrag = loadGeometry(ctx.tpl.dir, "cover-logo");
  const blankFrag = loadGeometry(ctx.tpl.dir, "cover-blank");
  const blank2Frag = loadGeometry(ctx.tpl.dir, "cover-blank2");
  const spacer = ctx.roleOr("coverSpacer", { para: { align: "LEFT", lineSpacing: 100 }, char: { font: "body", pt: 24 } });
  const blankPara = (frag: XmlNode | undefined) =>
    frag ? cloneFragment(frag, ctx.ids) : ctx.para({ paraPr: spacer.paraPr, runs: [{ charPr: spacer.charPr, text: "" }], vertsize: 2400, lineSpacing: 100 });
  const text = inlineText(b.inlines).replace(/\n/g, " ");
  if (titleFrag && logoFrag) {
    for (let i = 0; i < 4; i++) out.push(blankPara(blankFrag));
    const title = cloneFragment(titleFrag, ctx.ids);
    // the title lives in the rect's drawText; replace the CLICK_HERE field runs with one plain run
    const rect = findAll(title, "hp:rect")[0];
    const p = rect ? findAll(rect, "hp:p")[0] : undefined;
    if (p) {
      const refCharPr = childrenNamed(p, "hp:run").find((r) => findAll(r, "hp:t").length > 0)?.attrs.charPrIDRef ?? "20";
      // 긴 제목은 상자(높이 약 2줄)를 넘쳐 한글에서 첫 줄이 상자 위로 잘린다(담당자 화면 2026-10-02).
      // 「사업명」 뒤에서 줄을 나누고, 가장 긴 줄이 상자 폭에 들어가도록 글자 크기를 줄인다.
      const lines = splitCoverTitle(text);
      const info = ctx.reg.charPrInfo(Number(refCharPr));
      const basePt = info?.pt ?? 20;
      const boxPt = 405; // 상자 안쪽 폭(약 438pt)에서 HY헤드라인M 의 넓은 자폭 여유를 뺀 값
      const widest = Math.max(...lines.map((l) => ctx.textWidth(l, 1) / 100));
      const pt = Math.max(14, Math.min(basePt, Math.floor((boxPt / Math.max(widest, 1)) * 2) / 2));
      const charPr = pt === basePt || !info ? refCharPr : String(ctx.reg.charPr({ font: info.hangul, pt, bold: info.bold, color: info.color, ratio: info.ratio, spacing: info.spacing }));
      const kids: (XmlNode | string)[] = [];
      lines.forEach((l, i) => {
        if (i) kids.push(el("hp:lineBreak"));
        kids.push(l);
      });
      p.children = [el("hp:run", { charPrIDRef: charPr }, [el("hp:t", {}, kids)])];
      // user 2026-09-16: 사업명 문단의 문단 위 간격 5pt → 0 (reference paraPr 26 = 가운데 120 %, prev 5pt)
      p.attrs.paraPrIDRef = String(ctx.reg.paraPr({ align: "CENTER", lineSpacing: 120, prev: 0 }));
    }
    if (ctx.pendingPageBreak) title.attrs.pageBreak = "1";
    ctx.pendingPageBreak = false;
    out.push(title);
    for (let i = 0; i < 11; i++) out.push(blankPara(blankFrag));
    out.push(blankPara(blank2Frag));
    out.push(cloneFragment(logoFrag, ctx.ids));
    return out;
  }
  const title = ctx.roleOr("coverTitle", { para: { align: "CENTER", lineSpacing: 160 }, char: { font: "heading", pt: 20, color: "#000094" } });
  const pt = b.sizePt ?? 20;
  for (let i = 0; i < 3; i++) out.push(blankPara(undefined));
  const runs = ctx.runsFor(b.inlines, { font: "heading", pt, color: "#000094" }, pt === 20 ? title.charPr : undefined);
  out.push(ctx.para({ paraPr: title.paraPr, runs, vertsize: pt * 100, lineSpacing: 160 }));
  for (let i = 0; i < 2; i++) out.push(blankPara(undefined));
  void fs;
  return out;
}

/**
 * 표지 제목 줄 나누기 — 「사업명」 뒤의 꼬리(결과보고·사업계획(안))는 다음 줄로. 짧은 제목은 한 줄 그대로.
 * 참고 문서 표지도 "「2025 ○○○」" / "결과보고" 두 줄이다.
 */
export function splitCoverTitle(text: string): string[] {
  const t = text.trim();
  const m = /^(.*」)\s*(\S.*)$/.exec(t);
  if (m && t.length > 22) return [m[1], m[2]];
  return [t];
}

/** 본문 첫 쪽 맨 위의 제목 한 줄(meta.본문제목) — 가운데, HY헤드라인M, 아래 여백 */
function bodyTitle(ctx: WriterContext, text: string): XmlNode {
  const lines = splitCoverTitle(text);
  const widest = Math.max(...lines.map((l) => ctx.textWidth(l, 1) / 100));
  const pt = Math.max(14, Math.min(18, Math.floor((470 / Math.max(widest, 1)) * 2) / 2));
  const paraPr = ctx.reg.paraPr({ align: "CENTER", lineSpacing: 140, next: 1200 });
  const charPr = ctx.reg.charPr({ font: "heading", pt });
  // 표지는 쪽을 끝까지 채워 다음 블록이 넘쳐서 새 쪽에 오는 구조다 — 짧은 제목 한 줄은 표지 맨 아래에 붙어 버리므로 쪽을 나눈다
  // 줄 나눔은 splitCoverTitle 그대로 — 한 줄로 이으면 폭을 넘겨 "결과 / 보고" 처럼 낱말 중간에서 꺾였다
  return ctx.para({ paraPr, runs: [{ charPr, text: lines.join("\n") }], vertsize: pt * 100, lineSpacing: 140, forcePageBreak: true });
}

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";

/**
 * 결과보고서의 세부사업·회차 제목 — `① 1차 GEPA 포럼`. 띠·색 없이 굵은 글씨, □(16pt)보다 한 단계 작게, 두 칸 들여 □ 의 하위로
 * 보이게 한다(담당자 2026-11-11). 제목이 이미 ①… 로 시작하면 번호를 또 붙이지 않는다.
 */
function numberedSubHeading(ctx: WriterContext, n: number, title: string): XmlNode {
  const pt = 15;
  const t = title.trim();
  const text = /^[①-⑳]/.test(t) ? t : `${CIRCLED[n - 1] ?? `(${n})`} ${t}`;
  const paraPr = ctx.reg.keepWithNext(ctx.reg.paraPr({ align: "JUSTIFY", lineSpacing: 160, prev: 600 }));
  const charPr = ctx.reg.charPr({ font: "heading", pt, bold: true });
  return ctx.para({ paraPr, runs: [{ charPr, text: `  ${text}` }], vertsize: pt * 100, lineSpacing: 160 });
}

// ---- 장 제목 밴드 (Ⅰ | | 제목) ---------------------------------------------------------

export function chapterBand(ctx: WriterContext, numeral: string, title: string, spaceBefore = 0): XmlNode {
  const cols = [2986, 563, 44557];
  const margin = { l: 141, r: 141, t: 141, b: 141 };
  const numeralRole = ctx.roleOr("chapterNumeral", { para: { align: "CENTER", lineSpacing: 160 }, char: { font: "heading", pt: 20, bold: true, color: "#FFFFFF" } });
  const titleRole = ctx.roleOr("chapterTitle", { para: { align: "JUSTIFY", lineSpacing: 160 }, char: { font: "heading", pt: 18 } });
  const navy = { type: "SOLID" as const, widthMm: 0.5, color: NAVY };
  const bfNumeral = ctx.reg.borderFill({ l: navy, r: navy, t: navy, b: navy, fill: NAVY });
  const bfSpacer = ctx.reg.borderFill({ l: navy, r: "none", t: "none", b: "none" });
  const bfTitle = ctx.reg.borderFill({ l: "none", r: "none", t: navy, b: navy });
  const h = 3074;
  const tbl = table({
    id: ctx.ids.nextShapeId(),
    zOrder: ctx.ids.nextZOrder(),
    cols,
    rows: [
      {
        height: h,
        cells: [
          { col: 0, borderFill: bfNumeral, margin, paragraphs: [ctx.cellPara({ paraPr: numeralRole.paraPr, runs: [{ charPr: numeralRole.charPr, text: numeral }], vertsize: 2000, lineSpacing: 160, horzsize: cellInteriorWidth(cols[0], margin) })] },
          { col: 1, borderFill: bfSpacer, margin, paragraphs: [ctx.cellPara({ paraPr: ctx.reg.paraPr({ align: "JUSTIFY", lineSpacing: 160 }), runs: [{ charPr: titleRole.charPr, text: "" }], vertsize: 1800, lineSpacing: 160, horzsize: cellInteriorWidth(cols[1], margin) })] },
          { col: 2, borderFill: bfTitle, margin, paragraphs: [ctx.cellPara({ paraPr: titleRole.paraPr, runs: [{ charPr: titleRole.charPr, text: ` ${title}` }], vertsize: 1800, lineSpacing: 160, horzsize: cellInteriorWidth(cols[2], margin) })] },
        ],
      },
    ],
    borderFill: ctx.reg.gridBorderFill(),
    inMargin: { l: 140, r: 140, t: 140, b: 140 },
    outMargin: { l: 140, r: 140, t: 140, b: 140 },
    horzRelTo: "COLUMN",
    pageBreak: "NONE",
  });
  const anchor = ctx.roleOr("tableAnchor", { para: { align: "JUSTIFY", lineSpacing: 135 }, char: { font: "heading", pt: 16 } });
  const paraPr = ctx.reg.keepWithNext(spaceBefore > 0 ? ctx.reg.paraPr({ align: "JUSTIFY", lineSpacing: 135, prev: spaceBefore }) : anchor.paraPr);
  return ctx.para({ paraPr, runs: [{ charPr: anchor.charPr, nodes: [tbl] }], vertsize: h, lineSpacing: 100 });
}

// ---- 절 제목 칩 (1×1 light-blue band, file-5 style) ------------------------------------

function sectionChip(ctx: WriterContext, label: string, title: string): XmlNode {
  const width = 47907;
  const margin = { l: 141, r: 141, t: 141, b: 141 };
  // 절 제목은 □(16pt)보다 커야 위계가 선다 — 15pt 는 본문과 구분이 안 됐다(담당자 2026-10-06)
  const chipPt = 17;
  const chipRole = ctx.roleOr("chipTitle", { para: { align: "JUSTIFY", lineSpacing: 160 }, char: { font: "heading", pt: chipPt, bold: true } });
  const chipInfo = ctx.reg.charPrInfo(chipRole.charPr);
  const role = { paraPr: chipRole.paraPr, charPr: chipInfo && chipInfo.pt === chipPt ? chipRole.charPr : ctx.reg.charPr({ font: "heading", pt: chipPt, bold: true }) };
  const bf = ctx.reg.borderFill({ l: "none", r: "none", t: {}, b: {}, fill: CHIP_FILL });
  const text = ` ${label ? label + " " : ""}${title}`.replace(/\s+$/, "");
  const tbl = table({
    id: ctx.ids.nextShapeId(),
    zOrder: ctx.ids.nextZOrder(),
    cols: [width],
    rows: [{ height: 2900, cells: [{ col: 0, borderFill: bf, margin, paragraphs: [ctx.cellPara({ paraPr: role.paraPr, runs: [{ charPr: role.charPr, text }], vertsize: chipPt * 100, lineSpacing: 160, horzsize: cellInteriorWidth(width, margin) })] }] }],
    borderFill: ctx.reg.gridBorderFill(),
    inMargin: margin,
    outMargin: { l: 140, r: 140, t: 140, b: 140 },
  });
  const anchor = ctx.roleOr("tableAnchor", { para: { align: "JUSTIFY", lineSpacing: 135 }, char: { font: "heading", pt: 16 } });
  // 절 제목 위 8pt — 앞 절의 표·본문에 붙어 보이지 않게, 그리고 다음 문단과 같은 쪽에
  const paraPr = ctx.reg.keepWithNext(ctx.reg.paraPr({ align: "JUSTIFY", lineSpacing: 135, prev: 800 }));
  return ctx.para({ paraPr, runs: [{ charPr: anchor.charPr, nodes: [tbl] }], vertsize: 2900, lineSpacing: 100 });
}

// ---- 목적 박스 (❖ …) ----------------------------------------------------------------

// 요약 상자 글자는 본문과 같거나 작게(사용자 2026-12-07: 본문 13pt 에 상자 15pt 가 나왔다) — 기본 15pt 를 본문 크기로 묶는다
function summaryBox(ctx: WriterContext, b: Extract<Block, { k: "summaryBox" }>, bodyPt: number): XmlNode {
  const width = 47907;
  const margin = { l: 510, r: 510, t: 141, b: 141 };
  const interior = cellInteriorWidth(width, margin);
  const role0 = ctx.roleOr("summaryBox", { para: { align: "LEFT", lineSpacing: 160, hanging: 2048 }, char: { font: "table", pt: 15, spacing: -4, ratio: 97 } });
  const rolePt = ctx.reg.charPrInfo(role0.charPr)?.pt ?? 15;
  const pt = Math.min(rolePt, bodyPt);
  const spec = { font: "table" as const, pt, spacing: -4, ratio: 97 };
  const role = pt === rolePt ? role0 : { ...role0, charPr: ctx.reg.charPr(spec) };
  const glyph = b.glyph === "none" ? "" : `${b.glyph ?? "❖"} `;
  const paras: XmlNode[] = [];
  let height = margin.t + margin.b;
  for (const line of b.lines) {
    const groups = splitInlinesByNewline(line);
    for (const g of groups.length ? groups : [[]]) {
      const inl = glyph ? [{ t: "text" as const, text: glyph }, ...g] : g;
      paras.push(ctx.cellPara({ paraPr: role.paraPr, runs: ctx.runsFor(inl, spec, role.charPr), vertsize: pt * 100, lineSpacing: 160, horzsize: interior }));
      height += pt * 160 * ctx.lineCount(inlineText(inl), pt, interior - 2048);
    }
  }
  const thick = { type: "SOLID" as const, widthMm: 0.4, color: "#000000" };
  const bf = ctx.reg.borderFill({ l: "none", r: "none", t: thick, b: thick, fill: CHIP_FILL });
  const tbl = table({
    id: ctx.ids.nextShapeId(),
    zOrder: ctx.ids.nextZOrder(),
    cols: [width],
    rows: [{ height, cells: [{ col: 0, borderFill: bf, margin, paragraphs: paras }] }],
    borderFill: ctx.reg.gridBorderFill(),
    inMargin: margin,
    outMargin: { l: 283, r: 283, t: 283, b: 283 },
  });
  const anchor = ctx.roleOr("tableAnchor", { para: { align: "JUSTIFY", lineSpacing: 135 }, char: { font: "heading", pt: 16 } });
  return ctx.para({ paraPr: anchor.paraPr, runs: [{ charPr: anchor.charPr, nodes: [tbl] }], vertsize: height, lineSpacing: 100 });
}

// ---- 범정부오피스(범피스) 프로필 composites -------------------------------------------------

const BUMPIS_NAVY = "#1F3864";
const BUMPIS_UNDERLINE = "#4472C4";
const BUMPIS_TITLE_FILL = "#E6E6F5";

function hasApprovalMeta(doc: PlanDoc): boolean {
  const a = doc.meta.결재;
  return !!(doc.meta.등록번호 || (a && Object.values(a).some((v) => typeof v === "string" && v.trim())));
}

/** 제목 상자: 연보라 바탕 + 0.12mm 테두리, HY헤드라인M 18pt 가운데 (매뉴얼 14p·61p) */
function boxedTitle(ctx: WriterContext, b: Extract<Block, { k: "coverTitle" }>): XmlNode[] {
  const width = 47907;
  const margin = { l: 510, r: 510, t: 283, b: 283 };
  const pt = b.sizePt ?? 18;
  const paraPr = ctx.reg.paraPr({ align: "CENTER", lineSpacing: 160 });
  const runs = ctx.runsFor(b.inlines, { font: "heading", pt });
  const bf = ctx.reg.borderFill({ l: {}, r: {}, t: {}, b: {}, fill: BUMPIS_TITLE_FILL });
  const lines = ctx.lineCount(inlineText(b.inlines), pt, cellInteriorWidth(width, margin));
  const height = Math.round(lines * pt * 100 * 1.6) + margin.t + margin.b;
  const tbl = table({
    id: ctx.ids.nextShapeId(),
    zOrder: ctx.ids.nextZOrder(),
    cols: [width],
    rows: [{ height, cells: [{ col: 0, borderFill: bf, margin, paragraphs: [ctx.cellPara({ paraPr, runs, vertsize: pt * 100, lineSpacing: 160, horzsize: cellInteriorWidth(width, margin) })] }] }],
    borderFill: ctx.reg.gridBorderFill(),
    inMargin: margin,
    outMargin: { l: 140, r: 140, t: 140, b: 283 },
  });
  const anchor = ctx.roleOr("tableAnchor", { para: { align: "JUSTIFY", lineSpacing: 135 }, char: { font: "heading", pt: 16 } });
  return [ctx.para({ paraPr: anchor.paraPr, runs: [{ charPr: anchor.charPr, nodes: [tbl] }], vertsize: height, lineSpacing: 100 }), emitBlank(ctx, PLAN_BLANK_STYLE)];
}

/** 소제목: 남색 번호 칩 + 제목(파란 밑줄) (매뉴얼 6p·14p·24p) */
function numberedChip(ctx: WriterContext, label: string, title: string): XmlNode {
  const cols = [2600, 45300];
  const margin = { l: 141, r: 141, t: 141, b: 141 };
  const navy = { type: "SOLID" as const, widthMm: 0.12, color: BUMPIS_NAVY };
  const under = { type: "SOLID" as const, widthMm: 0.5, color: BUMPIS_UNDERLINE };
  const bfNo = ctx.reg.borderFill({ l: navy, r: navy, t: navy, b: navy, fill: BUMPIS_NAVY });
  const bfTitle = ctx.reg.borderFill({ l: "none", r: "none", t: "none", b: under });
  const noPara = ctx.reg.paraPr({ align: "CENTER", lineSpacing: 160 });
  const titlePara = ctx.reg.paraPr({ align: "LEFT", lineSpacing: 160 });
  const noChar = ctx.reg.charPr({ font: "heading", pt: 15, bold: true, color: "#FFFFFF" });
  const titleChar = ctx.reg.charPr({ font: "heading", pt: 15 });
  const h = 2600;
  const tbl = table({
    id: ctx.ids.nextShapeId(),
    zOrder: ctx.ids.nextZOrder(),
    cols,
    rows: [
      {
        height: h,
        cells: [
          { col: 0, borderFill: bfNo, margin, paragraphs: [ctx.cellPara({ paraPr: noPara, runs: [{ charPr: noChar, text: label }], vertsize: 1500, lineSpacing: 160, horzsize: cellInteriorWidth(cols[0], margin) })] },
          { col: 1, borderFill: bfTitle, margin: { l: 510, r: 141, t: 141, b: 141 }, paragraphs: [ctx.cellPara({ paraPr: titlePara, runs: [{ charPr: titleChar, text: title }], vertsize: 1500, lineSpacing: 160, horzsize: cellInteriorWidth(cols[1], { l: 510, r: 141 }) })] },
        ],
      },
    ],
    borderFill: ctx.reg.noneBorderFill(),
    inMargin: margin,
    outMargin: { l: 140, r: 140, t: 283, b: 140 },
  });
  const anchor = ctx.roleOr("tableAnchor", { para: { align: "JUSTIFY", lineSpacing: 135 }, char: { font: "heading", pt: 16 } });
  const paraPr = anchor.paraPr;
  return ctx.para({ paraPr, runs: [{ charPr: anchor.charPr, nodes: [tbl] }], vertsize: h, lineSpacing: 100 });
}

/** 글상자: 남색 이중선 상자 (매뉴얼 6p·14p) */
function textBox(ctx: WriterContext, b: Extract<Block, { k: "summaryBox" }>, bodyPt: number): XmlNode {
  const width = 47907;
  const margin = { l: 510, r: 510, t: 283, b: 283 };
  const interior = cellInteriorWidth(width, margin);
  const paraPr = ctx.reg.paraPr({ align: "JUSTIFY", lineSpacing: 160, hanging: 2048 });
  const pt = Math.min(15, bodyPt); // 상자 글자 ≤ 본문(사용자 2026-12-07)
  const base = { font: "table" as const, pt };
  const glyph = b.glyph === "none" ? "" : `${b.glyph ?? "◇"} `;
  const paras: XmlNode[] = [];
  let height = margin.t + margin.b;
  for (const line of b.lines) {
    for (const g of splitInlinesByNewline(line).length ? splitInlinesByNewline(line) : [[]]) {
      const inl = glyph ? [{ t: "text" as const, text: glyph }, ...g] : g;
      paras.push(ctx.cellPara({ paraPr, runs: ctx.runsFor(inl, base), vertsize: pt * 100, lineSpacing: 160, horzsize: interior }));
      height += pt * 160 * ctx.lineCount(inlineText(inl), pt, interior - 2048);
    }
  }
  const dbl = { type: "DOUBLE_SLIM" as const, widthMm: 0.5, color: BUMPIS_NAVY };
  const bf = ctx.reg.borderFill({ l: dbl, r: dbl, t: dbl, b: dbl });
  const tbl = table({
    id: ctx.ids.nextShapeId(),
    zOrder: ctx.ids.nextZOrder(),
    cols: [width],
    rows: [{ height, cells: [{ col: 0, borderFill: bf, margin, paragraphs: paras }] }],
    borderFill: ctx.reg.noneBorderFill(),
    inMargin: margin,
    outMargin: { l: 283, r: 283, t: 283, b: 283 },
  });
  const anchor = ctx.roleOr("tableAnchor", { para: { align: "JUSTIFY", lineSpacing: 135 }, char: { font: "heading", pt: 16 } });
  return ctx.para({ paraPr: anchor.paraPr, runs: [{ charPr: anchor.charPr, nodes: [tbl] }], vertsize: height, lineSpacing: 100 });
}

const PLAN_BLANK_STYLE: FamilyStyle = { bodyPt: 15, bodyLineSpacing: 160, body1Bold: false, body1Font: "body", notePt: 12, tableHeaderFill: "#D9D9D9", tableFontPt: 11, hangingIndent: true };
