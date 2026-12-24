/** 양식함 — 폴더를 훑어 목록을 만들고, 밖의 파일은 내주지 않으며, 남의 양식을 덮어쓰지 않는다 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FormCardDTO } from "@/lib/contracts";
import { removeSync } from "@/lib/fsSafe";
import { filterForms, RECENT_TAB } from "@/lib/forms/filter";
import { addForm, previewPage, guessCategory, listForms, removeForm, resolveForm } from "@/lib/forms/library";

const para = (t: string) => `<hp:p id="0" paraPrIDRef="0"><hp:run charPrIDRef="0"><hp:t>${t}</hp:t></hp:run></hp:p>`;
function hwpx(text = "사업 개요"): Uint8Array {
  return zipSync({
    mimetype: [strToU8("application/hwp+zip"), { level: 0 }],
    "Contents/header.xml": strToU8(`<hh:head><hh:charProperties><hh:charPr id="0" height="1500" textColor="#000000"></hh:charPr></hh:charProperties></hh:head>`),
    "Contents/section0.xml": strToU8(`<hs:sec>${para("2026년 시험 사업 계획(안)")}${para(`□ ${text}`)}${para("ㅇ 사업 내용을 적는 자리입니다. ".repeat(5))}</hs:sec>`),
  });
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gepa-forms-"));
});
afterEach(() => removeSync(dir));

describe("분류 짐작", () => {
  it.each([
    ["2025년 물류비 지원사업 결과보고.hwpx", "결과보고서"],
    ["결과 및 정산보고.hwp", "결과보고서"],
    ["2. 정산보고서.hwpx", "정산보고서"],
    ["2026년 사업 계획(안)_Body.hwpx", "사업계획서"],
    ["2026년 10월 사업 추진 현황 보고.hwpx", "업무보고"],
    ["모집 공고(안).hwpx", "공고문"],
    ["회의록.hwpx", "기타"],
  ])("%s → %s", (name, want) => expect(guessCategory(name)).toBe(want));
});

describe("양식함", () => {
  it("비어 있거나 폴더가 없어도 빈 목록이다", async () => {
    expect(await listForms(join(dir, "없음"))).toEqual([]);
  });

  it("넣은 양식이 분류·짜임과 함께 목록에 뜬다", async () => {
    const id = addForm("2026년 시험 계획(안).hwpx", hwpx(), undefined, dir);
    expect(id).toBe("사업계획서/2026년 시험 계획(안).hwpx");
    const [c] = await listForms(dir);
    expect(c).toMatchObject({ id, category: "사업계획서", name: "2026년 시험 계획(안)", error: null });
    expect(c.outline).toContain("□ 사업 개요");
  });

  it("탐색기로 넣은 파일도 뜨고, 잠금 파일·한글이 아닌 파일은 뜨지 않는다", async () => {
    mkdirSync(join(dir, "우리팀"));
    writeFileSync(join(dir, "우리팀", "주간.hwpx"), hwpx());
    writeFileSync(join(dir, "우리팀", "~$주간.hwpx"), "x");
    writeFileSync(join(dir, "우리팀", "표.xlsx"), "x");
    expect((await listForms(dir)).map((f) => f.id)).toEqual(["우리팀/주간.hwpx"]);
  });

  it("깨진 파일이 있어도 목록은 나오고 까닭을 보인다", async () => {
    addForm("좋은 계획.hwpx", hwpx(), "계획", dir);
    writeFileSync(join(dir, "계획", "깨진 계획.hwpx"), "not a zip");
    const forms = await listForms(dir);
    expect(forms).toHaveLength(2);
    expect(forms.find((f) => f.name === "깨진 계획")?.error).toBeTruthy();
    expect(forms.find((f) => f.name === "좋은 계획")?.error).toBeNull();
  });

  it("파일이 바뀌면 카드도 다시 만든다", async () => {
    const id = addForm("a 계획.hwpx", hwpx("처음"), "계획", dir);
    expect((await listForms(dir))[0].outline).toContain("□ 처음");
    writeFileSync(join(dir, id), hwpx("바뀐 제목입니다"));
    expect((await listForms(dir))[0].outline).toContain("□ 바뀐 제목입니다");
  });

  it("같은 이름은 덮어쓰지 않고, 내용까지 같으면 있던 것을 쓴다", async () => {
    const a = addForm("계획.hwpx", hwpx("하나"), "계획", dir);
    expect(addForm("계획.hwpx", hwpx("하나"), "계획", dir)).toBe(a);
    expect(addForm("계획.hwpx", hwpx("둘"), "계획", dir)).toBe("계획/계획 (2).hwpx");
    expect(Buffer.from(readFileSync(join(dir, a))).equals(Buffer.from(hwpx("하나")))).toBe(true);
  });

  it("한글 파일이 아니거나 읽을 수 없으면 받지 않는다", async () => {
    expect(() => addForm("a.pdf", strToU8("x"), undefined, dir)).toThrow(/hwpx·hwp/);
    expect(() => addForm("a.hwpx", strToU8("x"), undefined, dir)).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("분류에 경로를 넣어도 양식함 밖에 쓰지 않는다", async () => {
    const id = addForm("a.hwpx", hwpx(), "../../밖", dir);
    expect(resolveForm(id, dir)).toBe(join(dir, ...id.split("/")));
  });

  it("양식함 밖의 파일과 숨은 폴더는 내주지 않는다", async () => {
    const id = addForm("a.hwpx", hwpx(), "계획", dir);
    const outside = `${dir}-밖.hwpx`;
    writeFileSync(outside, hwpx());
    try {
      for (const bad of ["", "계획", `../${outside.split(/[\\/]/).pop()}`, outside, "계획/../../x.hwpx", ".cards.json"]) expect(resolveForm(bad, dir)).toBeNull();
    } finally {
      removeSync(outside);
    }
    expect(removeForm(id, dir)).toBe(true);
    const trashed = readdirSync(join(dir, ".trash"));
    expect(trashed).toHaveLength(1);
    expect(existsSync(join(dir, id))).toBe(false);
    expect(resolveForm(`.trash/${trashed[0]}`, dir)).toBeNull();
    expect(await listForms(dir)).toEqual([]);
    expect(removeForm(id, dir)).toBe(false);
  });
});

describe("previewPage", () => {
  const svg = (n: number) => `<svg><text x="1">${"가".repeat(n)}</text></svg>`;
  it("첫 쪽이 글자 적은 표지면 둘째 쪽, 아니면 첫 쪽", async () => {
    expect(previewPage([svg(40), svg(500)])).toBe(1);
    expect(previewPage([svg(400), svg(500)])).toBe(0);
    expect(previewPage([svg(40)])).toBe(0);
  });
});

describe("filterForms", () => {
  const card = (id: string, outline: string[] = []): FormCardDTO => ({ id, fileName: id, name: id.split("/")[1], category: id.split("/")[0], size: 1, pages: 1, outline, error: null });
  const forms = [card("계획/물류비 지원사업"), card("계획/카드 수수료"), card("결과/물류비", ["□ 총평"])];
  const ids = (o: Partial<Parameters<typeof filterForms>[1]>) => filterForms(forms, { category: "", query: "", recent: [], ...o }).map((f) => f.id);
  it("최근 쓴 양식이 맨 위에 온다", () => expect(ids({ recent: ["결과/물류비", "없어진 것"] })[0]).toBe("결과/물류비"));
  it("분류와 최근 탭으로 거른다", async () => {
    expect(ids({ category: "결과" })).toEqual(["결과/물류비"]);
    expect(ids({ category: RECENT_TAB, recent: ["계획/카드 수수료"] })).toEqual(["계획/카드 수수료"]);
  });
  it("띄어쓰기가 달라도, 장·절 제목으로도 찾는다", async () => {
    expect(ids({ query: "카드수수료" })).toEqual(["계획/카드 수수료"]);
    expect(ids({ query: "물류비 총평" })).toEqual(["결과/물류비"]);
  });
});
