/**
 * 내보내기 경고 가운데 에이전트가 원고를 고쳐 없앨 수 있는 것과, 그것을 고치라는 다듬기 지시.
 * 서버(실행 끝 자동 다듬기 — runIntegration)와 화면(미리보기의 「경고 고치기」 버튼)이 같이 쓴다 — 서버 모듈을 끌어오지 않게 따로 둔다.
 */
/**
 * 에이전트가 고칠 수 있는 내보내기 경고 — 편람 표기·문장(참고 등급 제외), 장·절 쪽 나눔, 원페이지 한 장 넘침, 원장과 다른 금액.
 * 렌더 실패·미리보기 같은 시스템 경고는 에이전트가 고칠 수 없어 뺀다.
 */
// 참고 등급 가운데 '항목 하나'는 담당자가 남은 경고로 손을 대야 했다 — ㅇ 아래 `-` 하나는 이어 쓸지·뺄지 판단이 필요해
// 자동 정리(govNormalize 는 `-` 아래 `·` 하나만 잇는다)가 아니라 다듬기에 넘긴다(결과보고서 ⑥ 맞춤형, 2026-10-22)
export function fixableWarnings(warnings: string[]): string[] {
  return warnings.filter((w) => (w.startsWith("[편람·") && !w.startsWith("[편람·참고")) || w.startsWith("[편람·참고·항목 하나]") || w.startsWith("[쪽 나눔]") || w.startsWith("[한 장 넘침]") || w.startsWith("[본보기 문장]") || w.startsWith("[정산·금액 대조]") || w.startsWith("[전년 문장]"));
}

/** 자동 다듬기 지시 — 경고 목록 + 대원칙(고치려고 필요한 내용을 빼지 않는다) */
export function docAutoFixInstruction(stage: string, warnings: string[]): string {
  const list = warnings.slice(0, 20);
  // 양식 맞춰 쓰기는 원고(draft.dsl.md)가 없다 — 고칠 목록을 고친다
  const target = stage === "template" ? "template/edits.json(고칠 목록)을 원본에 적용해" : `${stage}/draft.dsl.md 를`;
  const how = stage === "template" ? "template/edits.json 을 Edit 로 고친다(처음부터 다시 쓰지 않는다 — 넣은 줄을 빼거나 두 줄을 합치고, 두 줄로 넘어가는 문단은 한 줄로 줄인다)." : "원고를 Edit 로 고친다(처음부터 다시 쓰지 않는다).";
  return [
    `[자동 다듬기] 프로그램이 ${target} 한글 파일로 내보내 보니 아래 문제가 있다. ${how}`,
    "대원칙: 간결하게, 꼭 필요한 것은 빼지 않고 없어야 할 것은 넣지 않는다. 경고를 없애려고 계획 대비 실적·성과 같은 핵심을 빼지 않는다 — 줄일 것은 근거 문서번호·되풀이·경위·행정 세부다.",
    `- ${list.join("\n- ")}`,
    ...(warnings.length > list.length ? [`(그 밖에 ${warnings.length - list.length}건 — 같은 종류면 함께 고친다)`] : []),
  ].join("\n");
}

