/**
 * Client ⇄ server contracts shared by the API routes and the browser UI.
 * (Kept dependency-free so both sides can import it.)
 */
import type { Block, DocModel, Family, OfficialMeta } from "./docmodel/schema";
import type { ProjectKind } from "./kinds";

/** 문서·파이프라인 단계 — 화면에 탭으로 보이는 것들 */
export type Stage = "research" | "plan" | "notice" | "press" | "official" | "report" | "ledger" | "analysis" | "result" | "settlement" | "submit" | "template";
export const STAGES: Stage[] = ["research", "plan", "notice", "press", "official", "report", "ledger", "analysis", "result", "settlement", "submit", "template"];
export const STAGE_LABEL: Record<Stage, string> = {
  research: "조사",
  plan: "사업계획서",
  notice: "공고문",
  press: "보도자료",
  official: "공문서",
  report: "업무보고서",
  ledger: "정산자료",
  analysis: "성과 분석",
  result: "결과보고서",
  settlement: "정산보고서",
  submit: "제출 공문",
  template: "양식 맞춰 쓰기",
};
/**
 * 정산·결과보고(closeout)는 새 family 를 만들지 않는다 — 결과보고서는 사업계획서와 같은 내부결재
 * 보고서형(결재란·Ⅰ□ㅇ)이고, 정산보고서도 같은 템플릿에 `표지: 없음` 으로 위탁기관 서식을 그린다.
 * 제출 공문은 별지 제1호 기안문 그대로다. `ledger`(정산자료)는 문서가 아니다 — research 처럼 파일을 남긴다.
 */
export const STAGE_FAMILY: Partial<Record<Stage, Family>> = { plan: "plan", notice: "notice", press: "press", official: "official", report: "report", result: "plan", settlement: "settlement", submit: "official" };
/**
 * 문서가 아니라 마크다운 노트를 남기는 단계와 그 파일 — 화면은 이 파일을 보여 준다.
 * research 의 notes.md 는 에이전트가, ledger 의 summary.md 는 플랫폼이 원장을 계산해 쓴다.
 * analysis 의 notes.md 는 에이전트가 쓰는 성과 분석 메모다 — 결과보고서·정산보고서의 성과·우수사례·차년도 반영사항이 여기서 나온다.
 */
export const NOTES_STAGE_FILE: Partial<Record<Stage, string>> = { research: "research/notes.md", ledger: "ledger/summary.md", analysis: "analysis/notes.md" };
export function isNotesStage(stage: string): boolean {
  return Object.hasOwn(NOTES_STAGE_FILE, stage);
}

/** 공문에 붙인 참고 문서의 용도 — 에이전트에게 줄 지시가 이 값에 따라 갈린다 */
export const REFERENCE_ROLES = ["근거자료", "받은공문", "붙임"] as const;
export type ReferenceRole = (typeof REFERENCE_ROLES)[number];
/**
 * 용도를 묻지 않는 자리의 용도 — 가장 해가 적은 쪽(내용을 추려 쓰기만 한다).
 *
 * 두 자리가 이 값을 쓴다: **업무보고**(화면에 용도 라디오가 없다 — 붙인 문서는 언제나
 * 내용 근거자료다)와 **용도 없이 올라온 공문 첨부**(라우트를 직접 POST 한 경우).
 * 화면 label·프롬프트 줄 이름·base-plan.md 의 절 제목이 이 한 값에서 갈라져 나가야
 * 담당자가 적은 것과 에이전트가 읽는 것의 이름이 갈리지 않는다.
 */
export const DEFAULT_REFERENCE_ROLE: ReferenceRole = "근거자료";
/**
 * 용도별로 reference.changes 칸이 무엇을 담는지 — 폼의 label 과 프롬프트에 싣는 줄 이름이
 * 같아야 한다(다르면 담당자가 적은 것과 에이전트가 읽는 것의 이름이 갈린다). 그래서 한 벌만 둔다.
 */
export const REFERENCE_CHANGES_LABEL: Record<ReferenceRole, string> = {
  근거자료: "이 문서에서 쓸 내용",
  받은공문: "회신 취지",
  붙임: "붙임에 적을 이름",
};
/**
 * 용도별로 붙인 파일을 뭐라고 부를지 — 에이전트가 **실제로 읽는 파일**(reference/base-plan.md)의
 * 제목이 된다. 프롬프트만 고치면 모자란다: 그 파일이 스스로를 "기존 사업계획서"라고 소개하면
 * 에이전트는 붙임 서식을 갱신할 계획서로 읽는다.
 */
export const REFERENCE_DOC_TITLE: Record<ReferenceRole, string> = {
  근거자료: "참고 문서",
  받은공문: "받은 공문",
  붙임: "붙임 문서",
};
/**
 * 붙인 문서가 스스로를 뭐라고 소개할지 — `undefined` 는 "기존 사업계획서"(사업계획서 갱신)다.
 *
 * 프롬프트(`projectBrief`)와 에이전트가 여는 파일(`referenceMarkdown`)이 **같은 판정**을 써야
 * 한다. 한쪽만 갈라 놓으면 위 주석이 공문에서 짚은 일이 그대로 되풀이된다.
 * 업무보고는 용도를 묻지 않으므로(화면에 라디오가 없다) 언제나 기본 용도다.
 */
export function referenceRoleFor(kind: ProjectKind, 참고문서용도?: ReferenceRole): ReferenceRole | undefined {
  return kind === "program" ? undefined : (참고문서용도 ?? DEFAULT_REFERENCE_ROLE);
}

/** 실행 단위 — 문서 단계에 덧붙는 검토(review)를 포함한다. 어느 kind 의 탭에도 나오지 않는다. */
export type RunStage = Stage | "review";
export const RUN_STAGES: RunStage[] = [...STAGES, "review"];
export function isRunStage(v: unknown): v is RunStage {
  return typeof v === "string" && (RUN_STAGES as string[]).includes(v);
}

/**
 * 문서를 만들어 내는 단계인가 — 실시간 타이핑·doc.json 저장·HWPX 내보내기가 이 판정에 달려 있다.
 * STAGE_FAMILY 를 진실의 출처로 삼는다. 단계 이름을 손으로 나열하면 새 단계가 조용히 빠지고,
 * 그때 아무 오류도 나지 않는다(예전 runIntegration.ts 의 지역 상수가 그랬다).
 */
export function isDocStage(stage: string): boolean {
  return Object.hasOwn(STAGE_FAMILY, stage) && STAGE_FAMILY[stage as Stage] !== undefined;
}

export type RunStatus = "running" | "succeeded" | "failed" | "cancelled";

export interface ProjectDTO {
  id: string;
  /** 문서 종류 — 화면에 보이는 단계 목록이 여기서 파생된다 (lib/kinds.ts stagesOf) */
  kind: ProjectKind;
  title: string;
  topic: string;
  region: string;
  organizer: string;
  contact: {
    부서명: string;
    담당자?: string;
    전화: string;
    /** 결문 연락처의 전송(팩스) — OfficialMetaSchema.연락처.전송 과 같은 값 */
    전송?: string;
    이메일: string;
    우편주소?: string;
    /** 결문 연락처의 우편번호 — OfficialMetaSchema.연락처.우편번호 과 같은 값(우편주소 옆의 다섯 자리) */
    우편번호?: string;
    /**
     * 공문(official) 전용 — 결문 연락처의 홈페이지(OfficialMetaSchema.연락처.홈페이지 와 같은 값).
     * 비면 결문의 그 칸도 빈다: 스키마 기본값이 사라졌으므로 적지 않은 주소가 찍히지 않는다.
     */
    홈페이지?: string;
    /**
     * 공문(official) 전용 — 결문 오른쪽 끝에 찍히는 공개구분(OfficialMetaSchema.공개구분 과 같은 값).
     * 비공개 문서를 `공개` 로 내보내는 것은 되돌릴 수 없어서 화면에서 고르게 한다.
     */
    공개구분?: OfficialMeta["공개구분"];
    /** 공문(official) 전용 — OfficialMetaSchema 의 같은 이름 필드와 값이 같다(program 프로젝트는 쓰지 않는다) */
    수신유형?: OfficialMeta["수신유형"];
    /** 수신유형=수신자 일 때의 수신 대상 */
    수신?: string;
    /** 수신유형=수신자참조 일 때의 수신자 목록 — 쉼표로 구분한 문자열(배열로 바꾸는 것은 에이전트의 몫) */
    수신자?: string;
    /** 공문(official) 전용 — 결재란과 발신명의를 함께 정하는 전결 단계(OfficialMetaSchema.전결과 같은 값) */
    전결?: OfficialMeta["전결"];
    /** 공문(official) 전용 — 붙인 참고 문서의 용도. 값이 있으면 reference 도 있다 */
    참고문서용도?: ReferenceRole;
    /**
     * 업무보고(report) 전용 — 새 프로젝트 화면에서 고른 문서 형태. `간략` = 원페이지(본문 한 쪽) 보고, `세부` = 여러 쪽 개조식 내부 계획·보고,
     * `자동` = 본보기를 골라 에이전트가 정한다, `책자`·`상급기관` = 옛 프로젝트의 값.
     * ReportMetaSchema.형태(책자|간략|세부)와 짝이다 — `자동`은 화면에만 있는 값이다.
     */
    보고형태?: ReportForm;
    /**
     * 결과·정산(closeout) 전용 — 수탁사업(위탁기관 돈으로 하는 사업: 정산보고서·제출 공문까지)인지
     * 자체사업(자부담 100%: 결과보고서 하나로 끝)인지. 없으면 수탁(예전 프로젝트). lib/kinds.ts stagesOf 가 단계 목록을 가른다.
     */
    사업구분?: FundingType;
    /**
     * 양식 맞춰 쓰기(template) 전용 — `고쳐 쓰기` = 같은 문서를 새 자료로 고친다(경영목표·월별 현황처럼 내용을 이어 감),
     * `새로 쓰기` = 양식은 모양만 빌리고 내용·구성은 이번 자료로 쓴다(다른 기관 업무보고 양식에 우리 내용). 없으면 고쳐 쓰기.
     */
    양식쓰임?: TemplateMode;
  };
  /**
   * uploaded reference documents (projects/<id>/reference/<fileName>, text of all of them in reference/base-plan.md)
   * and what changes. `fileName` is the first file (the frozen prompts read it); `fileNames` lists every file in
   * upload order (absent on DTOs built by hand — treat as [fileName]).
   */
  reference?: { fileName: string; fileNames?: string[]; changes: string };
  createdAt: string;
  updatedAt: string;
}

export interface RunDTO {
  id: string;
  projectId: string;
  stage: Stage | "review";
  sessionId: string | null;
  status: RunStatus;
  model: string;
  startedAt: string;
  endedAt: string | null;
  numTurns: number | null;
  costUsd: number | null;
  error: string | null;
}

/** Events the DSL streaming parser produces while the agent types the document. */
export type DocEvent =
  /** a document stream starts; `rewrite` = the agent writes the file again in the same run (seq ≥ 2) */
  | { type: "doc.open"; stage?: string; seq?: number; rewrite?: boolean }
  | { type: "meta"; family: Family; meta: DocModel["meta"] }
  | { type: "block.open"; block: Block }
  | { type: "text.delta"; blockId: string; text: string }
  | { type: "block.upsert"; block: Block }
  | { type: "block.commit"; block: Block }
  /** the stream that `doc.open` started is complete (the Write finished / DOC>>> seen) */
  | { type: "doc.close"; seq?: number }
  | { type: "doc.final"; doc: DocModel };

/** Agent activity events (mirrors lib/agents/runner.ts AgentEvent, serialized). */
export type AgentActivityEvent =
  | { type: "init"; sessionId: string; model: string; tools: string[] }
  | { type: "text.delta"; text: string; parentToolUseId?: string | null }
  | { type: "assistant.text"; text: string; parentToolUseId?: string | null }
  | { type: "tool.start"; toolUseId: string; name: string; input?: unknown; parentToolUseId?: string | null }
  | { type: "tool.input.delta"; toolUseId: string; json: string }
  | { type: "tool.input"; toolUseId: string; name: string; input: unknown; parentToolUseId?: string | null }
  | { type: "tool.result"; toolUseId: string; name?: string; content: string; isError: boolean; parentToolUseId?: string | null }
  | { type: "subagent.start"; toolUseId: string; agent: string; description: string }
  | { type: "subagent.end"; toolUseId: string }
  | { type: "thinking"; text: string }
  | { type: "result"; ok: boolean; costUsd?: number; turns?: number; durationMs?: number; structured?: unknown; error?: string }
  | { type: "stderr"; text: string }
  | { type: "error"; message: string; hint?: string };

/** One SSE frame: `id: <seq>` `event: <kind>` `data: <json>` */
export type SseFrame =
  | { seq: number; kind: "agent"; data: AgentActivityEvent }
  | { seq: number; kind: "doc"; data: DocEvent }
  | { seq: number; kind: "run"; data: { status: RunStatus; error?: string } };

export interface ExportReportDTO {
  ok: boolean;
  pageCount: number;
  contentLossCount: number | null;
  appendedStyles: number;
  warnings: string[];
  errors: string[];
  builtAt: string;
  hash: string;
}

/** 업무보고 형태 선택지(새 프로젝트 화면). 첫 값이 기본값이다 — 한 장짜리 보고가 가장 많이 쓰인다(담당자 2026-11-09). */
/** 결과·정산 프로젝트의 사업 구분 — 자체사업은 위탁기관이 없어 정산보고서·제출 공문이 없다(담당자 2026-10-26) */
export const FUNDING_TYPES = ["수탁", "자체"] as const;
export type FundingType = (typeof FUNDING_TYPES)[number];

/**
 * 양식 맞춰 쓰기의 쓰임 — 담당자 2026-11-24: 행정안전부 업무보고 양식에 「'모두의 성장' 추진」을 쓰라고 했더니 행안부 내용이
 * 그대로 남았다(고쳐 쓰기 규칙: 근거 없는 원본 문장은 둔다). 모양만 빌리는 쓰임은 구성·분량이 자료를 따른다.
 */
export const TEMPLATE_MODES = ["고쳐 쓰기", "새로 쓰기"] as const;
export type TemplateMode = (typeof TEMPLATE_MODES)[number];

/** 양식함의 양식 한 장(GET /api/forms) — lib/forms/library.ts */
export interface FormCardDTO {
  /** 양식함 폴더 기준 상대 경로(/ 구분) */
  id: string;
  fileName: string;
  name: string;
  /** 양식함의 폴더 이름 */
  category: string;
  size: number;
  /** 쪽수 — 그려 보지 못했으면 null */
  pages: number | null;
  /** 장·절 줄 — 짜임을 보고 고르게 한다 */
  outline: string[];
  /** 읽지 못한 파일이면 까닭 — 목록에는 보이되 고를 수 없다 */
  error: string | null;
}

/**
 * 업무보고 형태의 저장값. 화면은 「원페이지(간략) / 세부(여러 쪽) / 자동」이다(2026-11-18 두 갈래, 2026-12-02 세부 더함 —
 * 내부 세부 계획이 책자로 나가 30쪽이 됐다). 원페이지 = `간략`, 세부 = `세부`, 자동 = `자동`
 * (자동이면 본보기 모음 lib/report/examples.ts 에서 고른다). `책자`·`상급기관`(상급기관은 책자형이되 장 여섯, 2026-11-16 C안)은
 * 화면에서 더 고르지 않지만 그 값으로 만든 옛 프로젝트가 있어 남긴다.
 */
export const REPORT_FORMS = ["간략", "세부", "책자", "상급기관", "자동"] as const;
export type ReportForm = (typeof REPORT_FORMS)[number];
