import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { buildHwpx } from "../../lib/hwpx/build";
import { parseDsl } from "../../lib/docmodel/dsl";

/**
 * 요약 상자 글자는 본문과 같거나 작게(사용자 2026-12-07).
 * 결과보고서(plan family)가 본문 13pt 에 ◇ 상자 15pt 로 나왔고, 간략 보고도 본문 14pt 에 상자 15pt 였다.
 */
const NOW = new Date("2026-12-07T00:00:00Z");

function pts(dsl: string, boxText: string, bodyText: string): { box: number; body: number } {
  const files = unzipSync(buildHwpx(parseDsl(dsl).doc, { now: NOW }).bytes);
  const dec = new TextDecoder();
  const header = dec.decode(files["Contents/header.xml"]);
  const sections = Object.keys(files).filter((k) => /^Contents\/section\d+\.xml$/.test(k)).map((k) => dec.decode(files[k])).join("");
  const heightOf = (id: string) => Number(new RegExp(`<hh:charPr id="${id}" height="(\\d+)"`).exec(header)?.[1] ?? NaN) / 100;
  const runPt = (text: string) => {
    const m = new RegExp(`<hp:run charPrIDRef="(\\d+)"[^>]*>(?:(?!<hp:run |</hp:run>)[\\s\\S])*?${text}`).exec(sections);
    expect(m, `run "${text}"`).toBeTruthy();
    return heightOf(m![1]);
  };
  return { box: runPt(boxText), body: runPt(bodyText) };
}

describe("요약 상자 글자 ≤ 본문", () => {
  it("결과보고서(plan): 상자 ≤ 본문 13pt", () => {
    const dsl = `---
family: plan
제목: 「시험 사업」 결과보고
부서: 전략기획팀
numbering: roman
---
\`\`\`box
◇ 상자요지문장입니다
\`\`\`
# 사업개요
ㅇ 본문항목문장입니다
`;
    const { box, body } = pts(dsl, "상자요지문장", "본문항목문장");
    expect(body).toBe(13);
    expect(box).toBeLessThanOrEqual(body);
  });

  it("간략 보고(report): 상자 ≤ 본문", () => {
    const dsl = `---
family: report
형태: 간략
제목: 시험 보고
부서: 전략기획팀
---
\`\`\`box
상자요지문장입니다
\`\`\`
## 개요
● 본문항목문장입니다
`;
    const { box, body } = pts(dsl, "상자요지문장", "본문항목문장");
    expect(box).toBeLessThanOrEqual(body);
  });
});
