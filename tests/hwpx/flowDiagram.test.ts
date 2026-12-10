import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { parseDsl } from "../../lib/docmodel/dsl";
import { buildHwpx } from "../../lib/hwpx/build";
import { validateHwpx } from "../../lib/hwpx/validate";

/**
 * 추진절차 표(role=flowDiagram) — 실문서 14건이 같은 모양(단계 4 + 사이 화살표 3, 단계명/내용/주체 3행)을 쓰는데
 * 전용 모양이 없어 일반 격자 표로 그려졌다(2026-10-30 확인). 실문서 35개 모양에서 고른 기관 관행:
 * 화살표 칸은 선 없이 「»」, 단계 칸은 좌우 선 없이 위아래만, 단계명 행은 회색 바탕.
 */
const DSL = `---
family: plan
제목: 실험
---
# 사업 개요
□ 추진절차
{table role=flowDiagram widths=102.6,18.2,102.6,18.2,105.5,18.2,99.8}
| 공고 및 모집 |   | 기업선정 |   | 사업 추진 |   | 지원금 지급 |
|---|---|---|---|---|---|---|
| - 공고 및 수요기업 모집 |   | - 기업선정 및 통보 | 〔그림〕 | - 기업별 과업 추진 |   | - 서류검토 후 지급 |
| 진흥원 |   | 진흥원 |   | 선정기업 |   | 진흥원 |
`;

interface CellInfo {
  row: number;
  col: number;
  text: string;
  sides: Record<string, string>;
  fill: string | null;
}

function flowCells(bytes: Uint8Array): CellInfo[] {
  const z = unzipSync(bytes);
  const sec = strFromU8(z["Contents/section0.xml"]);
  const head = strFromU8(z["Contents/header.xml"]);
  const tbl = [...sec.matchAll(/<hp:tbl\b[^>]*colCnt="7"[\s\S]*?<\/hp:tbl>/g)][0]?.[0];
  if (!tbl) throw new Error("7열 표가 없다");
  return [...tbl.matchAll(/<hp:tc\b[^>]*borderFillIDRef="(\d+)"[\s\S]*?<\/hp:tc>/g)].map((m) => {
    const bf = new RegExp(`<hh:borderFill id="${m[1]}"[\\s\\S]*?</hh:borderFill>`).exec(head)![0];
    const sides = Object.fromEntries([...bf.matchAll(/<hh:(left|right|top|bottom)Border type="(\w+)"/g)].map((x) => [x[1], x[2]]));
    const addr = /<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"/.exec(m[0])!;
    return { row: Number(addr[2]), col: Number(addr[1]), text: [...m[0].matchAll(/<hp:t>([^<]*)/g)].map((x) => x[1]).join(""), sides, fill: /faceColor="(#\w+)"/.exec(bf)?.[1] ?? null };
  });
}

describe("추진절차 표(flowDiagram)", () => {
  const built = buildHwpx(parseDsl(DSL).doc);
  const cells = flowCells(built.bytes);
  const at = (r: number, c: number) => cells.find((x) => x.row === r && x.col === c)!;

  it("화살표 칸은 선이 없고, 가운데 행에 「»」 — 〔그림〕 자리도 「»」", () => {
    for (const col of [1, 3, 5]) for (const row of [0, 1, 2]) expect(Object.values(at(row, col).sides).every((t) => t === "NONE"), `${row}행 ${col}열`).toBe(true);
    expect([at(1, 1).text, at(1, 3).text, at(1, 5).text]).toEqual(["»", "»", "»"]);
    expect([at(0, 1).text, at(2, 1).text]).toEqual(["", ""]);
  });

  it("단계 칸은 좌우 선 없이 위아래만, 단계명 행은 회색 바탕, 내용·주체 사이는 점선", () => {
    for (const col of [0, 2, 4, 6]) {
      expect(at(0, col).sides.left).toBe("NONE");
      expect(at(0, col).sides.right).toBe("NONE");
      expect(at(0, col).sides.top).toBe("SOLID");
      expect(at(0, col).fill).toBe("#D9D9D9");
      expect(at(1, col).fill).toBeNull();
      expect(at(1, col).sides.bottom).toBe("DASH");
      expect(at(2, col).sides.bottom).toBe("SOLID");
    }
  });

  it("role 이 없는 같은 표는 그대로 격자로 그린다", () => {
    const g = flowCells(buildHwpx(parseDsl(DSL.replace("role=flowDiagram ", "")).doc).bytes);
    expect(g.find((x) => x.row === 1 && x.col === 1)!.sides.left).toBe("SOLID");
  });

  it("rhwp 검증을 통과한다", async () => {
    const v = await validateHwpx(built.bytes);
    expect(v.errors).toEqual([]);
    expect(v.contentLoss?.count).toBe(0);
  }, 60_000);
});
