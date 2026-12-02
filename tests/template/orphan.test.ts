import { describe, expect, it } from "vitest";
import { orphanHeadings, type OrphanInput, type ParaKind } from "../../lib/template/fit";

/**
 * 양식 맞춰 쓰기 ⑥ 제목 넘기기 — 쪽 끝에 홀로 남은 제목 묶음 고르기(2026-11-27 AX 계획 장 제목 상자).
 * 문단마다 [종류, 시작 쪽, 끝 쪽, 쪽 나눔] 으로 배치를 적는다.
 */
const lay = (rows: Array<[ParaKind, number, number?, boolean?]>, section = 0): OrphanInput[] =>
  rows.map(([kind, startPage, endPage, forced], id) => ({ id, section, kind, startPage, endPage: endPage ?? startPage, forced: !!forced }));

describe("홀로 남은 제목 고르기", () => {
  it("쪽 끝의 제목 상자 + 빈 줄을 묶음으로 고른다", () => {
    const pos = lay([["body", 0], ["body", 0], ["heading", 0], ["blank", 0], ["body", 1], ["body", 1]]);
    expect(orphanHeadings(pos)).toEqual([{ first: 2, ids: [2, 3] }]);
  });

  it("장 띠 + 과제 띠처럼 겹친 제목은 맨 앞 제목부터 묶는다", () => {
    const pos = lay([["body", 0], ["heading", 0], ["blank", 0], ["heading", 0], ["body", 1]]);
    expect(orphanHeadings(pos)).toEqual([{ first: 1, ids: [1, 2, 3] }]);
  });

  it("다음 내용이 일부러 새 쪽(쪽 나눔)에서 시작하면 건드리지 않는다", () => {
    const pos = lay([["body", 0], ["heading", 0], ["body", 1, 1, true]]);
    expect(orphanHeadings(pos)).toEqual([]);
  });

  it("다음 구역이면 건드리지 않는다", () => {
    const pos = [...lay([["body", 0], ["heading", 0]]), ...lay([["body", 1]], 1).map((q) => ({ ...q, id: 2 }))];
    expect(orphanHeadings(pos)).toEqual([]);
  });

  it("제목과 본문이 같은 쪽이면 고르지 않는다", () => {
    const pos = lay([["body", 0], ["heading", 0], ["body", 0, 1]]);
    expect(orphanHeadings(pos)).toEqual([]);
  });

  it("쪽 맨 위에서 시작한 제목 묶음(한 쪽이 제목뿐)은 넘겨도 소용없어 뺀다", () => {
    const pos = lay([["body", 0], ["heading", 1, 1, true], ["body", 2]]);
    expect(orphanHeadings(pos)).toEqual([]);
  });

  it("앞 문단이 쪽을 넘어 이어 온 경우에도 그 뒤 제목은 고른다", () => {
    const pos = lay([["body", 0, 1], ["heading", 1], ["body", 2]]);
    expect(orphanHeadings(pos)).toEqual([{ first: 1, ids: [1] }]);
  });
});
