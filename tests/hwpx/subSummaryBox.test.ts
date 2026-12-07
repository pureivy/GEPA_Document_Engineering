import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { buildHwpx } from "../../lib/hwpx/build";
import { parseDsl } from "../../lib/docmodel/dsl";

/** 과제별 요지(하늘색 띠 상자)는 맑은 고딕·보통 굵기(사용자 2026-12-07) */
describe("과제별 요지 상자 글꼴", () => {
  it("세부 보고의 ## 아래 상자는 맑은 고딕, 굵게 하지 않는다", () => {
    const dsl = [
      "---", "family: report", "형태: 세부", "제목: 시험 계획", "부서: 전략기획팀", "---",
      "# 세부 추진 방안", "```box", "장요지문장입니다", "```",
      "## ① 첫 과제", "```box", "과제요지문장입니다", "```", "□ 본문", "● 내용", "",
    ].join("\n");
    const files = unzipSync(buildHwpx(parseDsl(dsl).doc, { now: new Date("2026-12-07T00:00:00Z") }).bytes);
    const dec = new TextDecoder();
    const header = dec.decode(files["Contents/header.xml"]);
    const sec = Object.keys(files).filter((k) => /^Contents\/section\d+\.xml$/.test(k)).map((k) => dec.decode(files[k])).join("");
    const m = /<hp:run charPrIDRef="(\d+)"[^>]*>(?:(?!<hp:run |<\/hp:run>)[\s\S])*?과제요지문장/.exec(sec);
    expect(m).toBeTruthy();
    const i = header.indexOf(`<hh:charPr id="${m![1]}"`);
    const pr = header.slice(i, header.indexOf("</hh:charPr>", i));
    expect(pr).not.toMatch(/<hh:bold\b/);
    const hangulId = /<hh:fontRef hangul="(\d+)"/.exec(pr)![1];
    const hangulFonts = header.slice(header.indexOf('<hh:fontface lang="HANGUL"'), header.indexOf("</hh:fontface>", header.indexOf('<hh:fontface lang="HANGUL"')));
    expect(new RegExp(`<hh:font id="${hangulId}" face="맑은 고딕"`).test(hangulFonts)).toBe(true);
  });
});
