import { describe, expect, it } from "vitest";
import { parseDsl } from "../../lib/docmodel/dsl";
import { bodyPageCount, onePageWarnings } from "../../lib/hwpx/onePage";
import { fixableWarnings } from "../../lib/stages/runIntegration";
import { noPageNumber } from "../../lib/hwpx/export";
import { buildHwpx } from "../../lib/hwpx/build";

/**
 * 원페이지(간략) 업무보고는 본문이 한 쪽이어야 한다 — 뒷장 「참고 N」 쪽은 세지 않는다(담당자 2026-11-18, 장부 P3).
 * 쪽 글은 한글이 읽어 준 모양(hangul.ts): 문단마다 한 줄, 표 안 글은 나오지 않는다.
 */
const head = (형태: string) => `---
family: report
형태: ${형태}
제목: 도내 중소기업 및 소상공인 현황
부서: 전략기획팀
---
`;
const BODY = `## 중소기업의 정의
● **(중소기업)** 업종별 매출액 기준·자산총액·독립성 요건을 모두 갖춘 기업 ☞ 참고 1
- 3년 평균매출액등이 업종별 기준 이하
`;
const REF = `<참고 1 주된 업종별 중소기업 규모 기준>
## 평균매출액등 기준
| 규모 기준 | 해당 업종 |
|---|---|
| 1,800억원 이하 | 1차 금속 |
※ 출처: 「중소기업기본법 시행령」 [별표 1]
`;
const doc = (형태: string, ref = true) => parseDsl(head(형태) + BODY + (ref ? REF : "")).doc;

const page1 = "도내 중소기업 및 소상공인 현황\n□ 중소기업의 정의\nㅇ (중소기업) 업종별 매출액 기준·자산총액·독립성 요건을 모두 갖춘 기업 ☞ 참고 1";
const page2Body = "- 3년 평균매출액등이 업종별 기준 이하";
const refPage = "\n평균매출액등 기준\n\n※ 출처: 「중소기업기본법 시행령」 [별표 1]";

describe("원페이지 한 장 넘침", () => {
  it("본문 한 쪽 + 참고 한 쪽이면 경고하지 않는다(참고는 세지 않는다)", () => {
    expect(bodyPageCount(doc("간략"), [page1 + "\n" + page2Body, refPage])).toBe(1);
    expect(onePageWarnings(doc("간략"), [page1 + "\n" + page2Body, refPage])).toEqual([]);
  });

  it("본문이 두 쪽으로 넘치면 [한 장 넘침] 경고를 내고, 자동 다듬기 대상이다", () => {
    const w = onePageWarnings(doc("간략"), [page1, page2Body, refPage]);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^\[한 장 넘침\] .*본문이 2쪽/);
    expect(w[0]).toContain("☞ 참고");
    expect(fixableWarnings(w)).toEqual(w);
  });

  it("참고가 없으면 전체 쪽 수가 본문이다", () => {
    expect(onePageWarnings(doc("간략", false), [page1, page2Body])).toHaveLength(1);
    expect(onePageWarnings(doc("간략", false), [page1 + "\n" + page2Body])).toEqual([]);
  });

  it("책자형은 쪽 수를 따지지 않는다", () => {
    expect(onePageWarnings(doc("책자", false), [page1, page2Body, "x"])).toEqual([]);
  });

  it("참고 시작 쪽을 못 찾으면 판정하지 않는다(틀린 경고를 내지 않는다)", () => {
    expect(bodyPageCount(doc("간략"), [page1, page2Body, "엉뚱한 쪽"])).toBeNull();
    expect(onePageWarnings(doc("간략"), [page1, page2Body, "엉뚱한 쪽"])).toEqual([]);
  });
});

describe("원페이지 쪽번호", () => {
  // 2026-11-30 AX 한 장 계획: 참고 뒷장이 붙어 두 쪽이 되자 「- 1 -」이 찍혔다 — 한 쪽일 때만 빼고 있었다
  it("원페이지는 참고 뒷장이 붙어 쪽이 늘어도 쪽번호를 뺀다", () => {
    expect(noPageNumber(doc("간략"), 2)).toBe(true);
    expect(noPageNumber(doc("간략"), 1)).toBe(true);
  });
  it("다른 문서는 한 쪽일 때만 뺀다", () => {
    expect(noPageNumber(doc("책자"), 1)).toBe(true);
    expect(noPageNumber(doc("책자"), 3)).toBe(false);
  });
});

/**
 * 세부(여러 쪽) 형태 — 2026-11-30 내부 세부 계획(내용 7쪽)이 책자로 30쪽이 됐고, 간략으로 바꾸니 한 장 넘침이 걸렸다.
 * 간략과 같은 모양(표지·목차·간지 없음, 장은 이어 쓰는 Ⅰ 머리)이되 한 장 제한과 쪽번호 빼기가 없다.
 */
describe("세부(여러 쪽) 형태", () => {
  const 세부 = (body: string) => parseDsl(`---
family: report
형태: 세부
제목: 중소기업 AX 대전환 지원 계획
부서: 경영기획실
---
${body}`).doc;
  const LONG = Array.from({ length: 4 }, (_, k) => `# 과제 ${k + 1}
## 추진배경
● 배경 문장 ${k}
## 주요 내용
□ 진단
● 기업별 진단 ${k}
- 세부 ${k}
`).join("");

  it("한 장 넘침 경고를 내지 않고, 쪽번호는 한 쪽일 때만 뺀다", () => {
    const d = 세부(LONG);
    expect(onePageWarnings(d, ["1쪽 글", "2쪽 글", "3쪽 글"])).toEqual([]);
    expect(noPageNumber(d, 3)).toBe(false);
    expect(noPageNumber(d, 1)).toBe(true);
  });

  it("표지·목차·간지 없이 장을 Ⅰ 머리로 이어 쓰고 새 쪽을 열지 않는다", () => {
    const built = buildHwpx(세부(LONG));
    const x = built.sectionXml;
    // 장 머리는 번호 칸 | 제목 칸 띠(briefChapter)
    expect(x).toMatch(/<hp:t>Ⅰ<\/hp:t>[\s\S]*?<hp:t>과제 1<\/hp:t>/);
    expect(x).toMatch(/<hp:t>Ⅳ<\/hp:t>[\s\S]*?<hp:t>과제 4<\/hp:t>/);
    // 첫 문단(구역 설정) 말고는 쪽 나눔이 없다 — 책자는 표지 뒤·간지마다 새 쪽이었다
    expect((x.match(/pageBreak="1"/g) ?? []).length).toBe(0);
  });

  it("절 안에 □ 줄이 있으면 절 머리를 「1. 제목」으로 올려 □ 가 두 겹 쌓이지 않는다", () => {
    const x = buildHwpx(세부(LONG)).sectionXml;
    expect(x).not.toContain("□ 주요 내용");
    expect(x).toMatch(/[0-9]\. 주요 내용/);
    expect(x).toContain("□ 추진배경"); // □ 줄이 없는 절은 그대로 □
  });
});
