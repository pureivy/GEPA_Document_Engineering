import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { buildHwpx } from "../../lib/hwpx/build";
import { parseDsl } from "../../lib/docmodel/dsl";

/** 표 선은 모두 같은 0.12mm, 바깥 좌우는 투명선(사용자 2026-12-07) */
describe("표 테두리: 모두 같은 굵기, 좌우 투명", () => {
  it("결과보고서(plan) 표 — 위·머리글 아래·맨 아래 모두 0.12mm, 바깥 좌우 없음", () => {
    const dsl = `---
family: plan
제목: 「시험 사업」 결과보고
부서: 전략기획팀
numbering: roman
---
# 추진결과
| 구 분 | 계 획 | 실 적 |
|---|---|---|
| 가 | 1 | 2 |
| 나 | 3 | 4 |
`;
    const files = unzipSync(buildHwpx(parseDsl(dsl).doc, { now: new Date("2026-12-07T00:00:00Z") }).bytes);
    const dec = new TextDecoder();
    const header = dec.decode(files["Contents/header.xml"]);
    const sec = Object.keys(files).filter((k) => /^Contents\/section\d+\.xml$/.test(k)).map((k) => dec.decode(files[k])).join("");
    const width = (id: string, side: string) => {
      const i = header.indexOf(`<hh:borderFill id="${id}"`);
      const b = header.slice(i, header.indexOf("</hh:borderFill>", i));
      return Number(new RegExp(`<hh:${side}Border type="[A-Z_]+" width="([0-9.]+) mm"`).exec(b)?.[1] ?? NaN);
    };
    const tbl = [...sec.matchAll(/<hp:tbl [\s\S]*?<\/hp:tbl>/g)].map((m) => m[0]).find((t) => t.includes("실 적"))!;
    const rows = [...tbl.matchAll(/<hp:tr>([\s\S]*?)<\/hp:tr>/g)].map((m) => /borderFillIDRef="(\d+)"/.exec(m[1].slice(m[1].indexOf("<hp:tc")))![1]);
    expect(width(rows[0], "top")).toBe(0.12);
    expect(width(rows[0], "bottom")).toBe(0.12);
    expect(width(rows[1], "top")).toBe(0.12);
    expect(width(rows[2], "bottom")).toBe(0.12);
    const i = header.indexOf(`<hh:borderFill id="${rows[1]}"`);
    expect(header.slice(i, header.indexOf("</hh:borderFill>", i))).toMatch(/<hh:leftBorder type="NONE"/);
  });
});
