"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FolderOpen, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import { DEFAULT_REFERENCE_ROLE, FUNDING_TYPES, TEMPLATE_MODES, type TemplateMode, REFERENCE_CHANGES_LABEL, REFERENCE_DOC_TITLE, REFERENCE_ROLES, type FundingType, type ProjectDTO, type ReferenceRole, type ReportForm } from "@/lib/contracts";
import { OfficialMetaSchema } from "@/lib/docmodel/schema";
import { approvalLineFor, approvalLineUpTo, DEFAULT_DELEGATION, DELEGATION_LEVELS, findUnit, senderTitleFor, type DelegationLevel } from "@/lib/org";
import { api, ApiError, errorMessage, type NewProjectInput } from "@/lib/client/api";
import { cn, formatDateTime } from "@/lib/client/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FormPicker } from "@/components/pipeline/FormPicker";
import { KIND_LABEL, PROJECT_KINDS, type ProjectKind } from "@/lib/kinds";
import { contactDefaults, PREF_PLAN_RESEARCH, rememberForm, saveContactPref, useBoolPref, useContactPref, writePref } from "@/lib/client/prefs";

/** 종류별 한 줄 설명 — 라디오 옆에 그대로 보인다 */
/**
 * 업무보고 형태 — 「원페이지(간략) / 자동」 두 갈래(담당자 2026-11-18). 자동이면 에이전트가 진흥원 실제 보고서 본보기
 * 모음(lib/report/examples.ts)에서 지시와 가까운 것을 골라 형태·짜임·분량을 따른다. 고정 「참조 양식」 목록은 같은 날
 * 폐기했다 — 목록에 없는 보고를 끼워 맞추게 되고, 실문서 없는 양식(상급기관)이 생겼다.
 * 저장값: 원페이지 = `간략`, 자동 = `자동`. 예전 값 `책자`·`상급기관`은 옛 프로젝트에만 남고 프롬프트가 그대로 읽는다.
 */
type ReportMode = Extract<ReportForm, "간략" | "세부" | "자동">;
const REPORT_MODES: readonly ReportMode[] = ["간략", "세부", "자동"];
const REPORT_MODE_LABEL: Record<ReportMode, string> = { 간략: "원페이지(간략)", 세부: "세부(여러 쪽)", 자동: "자동" };
const REPORT_MODE_HINT: Record<ReportMode, string> = {
  간략: "제목 띠와 □·ㅇ·- 개조식으로 본문을 한 쪽에 끝냅니다. 길지만 근거로 필요한 기준표·명세는 ☞ 참고로 뒷장에 붙입니다.",
  세부: "원페이지와 같은 모양(제목 띠, Ⅰ → □ → ㅇ → - 이어 쓰기)으로 쪽 수 제한 없이 씁니다. 표지·목차·간지 없이 내부 세부 계획·보고에 씁니다.",
  자동: "진흥원 실제 보고서 본보기 중 지시와 대상·성격·분량이 가장 가까운 것을 골라 짜임과 분량을 따릅니다. 따라 할 문서가 있으면 지시에 \"○○ 보고처럼\"이라고 적거나 첨부하세요.",
};

/** 결과·정산 사업 구분 — 고르면 만들 단계가 달라진다(lib/kinds.ts stagesOf) */
const FUNDING_LABEL: Record<FundingType, string> = { 수탁: "수탁사업", 자체: "자체사업" };
const FUNDING_HINT: Record<FundingType, string> = {
  수탁: "도·시군 등 위탁기관 돈으로 한 사업 — 정산자료 → 성과 분석 → 결과보고서 → 정산보고서 → 제출 공문",
  자체: "진흥원 자부담(목적사업비) 100% 사업 — 위탁기관이 없어 결과보고서 하나로 끝냅니다(정산보고서·제출 공문 없음)",
};

/**
 * 양식 맞춰 쓰기의 쓰임 — 기본값을 두지 않고 고르게 한다. 담당자 2026-11-24: 다른 기관 업무보고 양식에 우리 내용을 쓰려 했는데
 * 고쳐 쓰기로 돌아 원본 내용이 그대로 남았다. 둘 다 흔하다(경영목표·월별 현황은 고쳐 쓰기, 언론브리핑·행안부 양식은 새로 쓰기).
 */
const TEMPLATE_MODE_HINT: Record<TemplateMode, string> = {
  "고쳐 쓰기": "같은 문서를 새 자료로 고칩니다 — 지난달 현황 → 이번 달, 경영목표 중 우리 팀 부분만. 틀·쪽수를 지키고 범위 밖은 그대로 둡니다",
  "새로 쓰기": "양식은 모양만 빌립니다 — 다른 기관·다른 사업 문서의 꼴에 이번 내용을 정리. 원본 내용은 지우고, 구성·분량은 자료에 맞춥니다",
};

const KIND_HINT: Record<ProjectKind, string> = {
  program: "조사 → 사업계획서 → 공고문 → 보도자료를 차례로 만듭니다.",
  official: "별지 제1호 기안문 한 건을 만듭니다.",
  report: "업무보고를 만듭니다 — 한 쪽짜리 원페이지(간략) 보고, 또는 진흥원 실제 보고서 본보기를 골라 따르는 자동.",
  // 업무보고처럼 한 줄에 들어가게 짧게 둔다(2026-11-16)
  closeout: "사업 종료 후 정산자료 → 성과 분석 → 결과보고서를 만들고, 수탁사업은 정산보고서 → 공문까지 만듭니다.",
  template: "한글 파일(양식)의 모양을 그대로 살려 씁니다 — 같은 문서를 고쳐 쓰거나, 모양만 빌려 새 내용으로 씁니다. 첫 파일이 양식, 나머지는 참고 문서입니다.",
};

/** 정산·결과보고 자료로 받는 형식 — lib/closeout/materials.ts MATERIAL_EXTENSIONS 와 같다 */
const MATERIAL_ACCEPT = ".zip,.xlsx,.xls,.csv,.hwp,.hwpx,.pdf,.docx,.md,.txt,.png,.jpg,.jpeg";

/** 공문 수신유형 — OfficialMetaSchema 에서 그대로 가져온다(손으로 다시 적으면 둘이 갈라질 수 있다). export 는 드리프트 가드 테스트용. */
export const RECIPIENT_KINDS = OfficialMetaSchema.shape.수신유형.options;
/**
 * 공문 결문의 공개구분 — 값을 손으로 나열하지 않고 스키마에서 가져온다(수신유형과 같은 이유).
 * 이 필드는 `.default("공개")` 를 달고 있어 `.options` 가 겉에 없다 — 한 겹 벗겨 읽는다.
 */
export const DISCLOSURE_KINDS = OfficialMetaSchema.shape.공개구분.unwrap().options;
type DisclosureKind = (typeof DISCLOSURE_KINDS)[number];
export type RecipientKind = (typeof RECIPIENT_KINDS)[number];
/** 수신유형별로 값을 담는 front-matter 키. 내부결재는 수신 대상이 없다 */
export const RECIPIENT_KEY: Record<RecipientKind, "" | "수신" | "수신자"> = { 내부결재: "", 수신자: "수신", 수신자참조: "수신자" };

/**
 * 공문 전결 단계 — 값은 조직 사실이라 lib/org.ts 에 한 벌만 두고 화면과 OfficialMetaSchema 가
 * 같은 배열을 쓴다(수신유형을 스키마에서 가져오는 것과 같은 이유). 드리프트 가드는
 * tests/ui/recipientKinds.test.ts 가 스키마와 대조한다.
 */
export { DELEGATION_LEVELS, DEFAULT_DELEGATION };

/**
 * 용도 라디오의 표시 이름과 changes 칸 hint — 화면에서만 쓰는 문구다.
 * 값 자체(REFERENCE_ROLES)와 changes 칸의 label 은 lib/contracts.ts 가 단일 출처다(프롬프트와 같아야 한다).
 */
const REFERENCE_ROLE_UI: Record<ReferenceRole, { 표시: string; hint: string }> = {
  근거자료: { 표시: "내용 근거자료", hint: "이 문서에서 가져다 쓸 내용" },
  받은공문: { 표시: "받은 공문 (회신)", hint: "무엇에 대한 회신인지" },
  붙임: { 표시: "붙임 문서", hint: "붙임 줄에 적을 문서 이름" },
};

const EMPTY: NewProjectInput = {
  kind: "program",
  title: "",
  topic: "",
  // 화면에서 묻지 않는다(2026-11-16). 예전 기본값 안동시가 도 단위 사업에도 실렸다
  region: "",
  organizer: "(재)경상북도경제진흥원",
  contact: { 부서명: "", 담당자: "", 전화: "", 전송: "", 이메일: "", 우편주소: "", 우편번호: "", 홈페이지: "" },
};

/** mounted only while open, so every opening starts from a blank form (연락처만 지난번 값에서 이어 쓴다) */
function NewProjectDialog({ latest, onClose, onCreated }: { latest: ProjectDTO | undefined; onClose: () => void; onCreated: (p: ProjectDTO) => void }) {
  // 연락처는 이 PC에서 가장 최근에 만든 프로젝트의 값으로 시작한다(없으면 이 브라우저에 담아 둔 값,
  // 그것도 없으면 빈 칸) — 프로젝트마다 다시 치지 않게 한다(user 2026-09-22, 2026-10-27).
  // 폼이 열릴 때 한 번만 읽는다: 그 뒤의 편집은 이 프로젝트만의 것이다.
  const saved = useContactPref();
  const [form, setForm] = useState<NewProjectInput>(() => ({ ...EMPTY, contact: { ...EMPTY.contact, ...contactDefaults(latest?.contact, saved) } }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 참고 문서를 읽지 못해 프로젝트를 되돌렸을 때 그 파일 — 「빼기」로 고르게 한다(장부 U3)
  const [failedRef, setFailedRef] = useState<string | null>(null);
  // 관련 문서 업로드 (선택, 여러 개): 고른 순서대로 쌓인다 — 사업계획서 갱신에서는 첫 파일이 기존 사업계획서다.
  // 바뀌는 내용(changes)·용도는 올린 문서 전부에 한 번 적용된다. 업로드 뒤 전체 자동 실행(사업만).
  const [refFiles, setRefFiles] = useState<File[]>([]);
  const refFile = refFiles[0] ?? null;
  /** 주제 기본 문구에 넣는 파일 이름 — 여럿이면 "첫 파일 외 N건" */
  const refLabel = refFiles.length > 1 ? `${refFiles[0].name} 외 ${refFiles.length - 1}건` : (refFile?.name ?? "");
  const [changes, setChanges] = useState("");
  const [autoRun, setAutoRun] = useState(true);
  // 공문에 붙인 문서의 용도 — 프로젝트마다 다르므로 브라우저에 기억하지 않는다
  const [refRole, setRefRole] = useState<ReferenceRole>("근거자료");
  // 공문 전용 입력. DB 컬럼이 아니라 contact(looseObject)에 실려 프롬프트로 가고, 에이전트가 front-matter 에 쓴다(스펙 §5.4 — 연락처와 같은 근거)
  const [recipientKind, setRecipientKind] = useState<RecipientKind>("수신자");
  const [recipient, setRecipient] = useState("");
  const [delegation, setDelegation] = useState<DelegationLevel>(DEFAULT_DELEGATION);
  // 공개구분은 되돌리기 어려운 선택이다 — 비공개 문서를 공개로 내보내면 주워 담을 수 없다.
  const [disclosure, setDisclosure] = useState<DisclosureKind>(DISCLOSURE_KINDS[0]);
  // 업무보고 형태 — 기본은 원페이지(한 장짜리가 가장 많이 쓰인다, 담당자 2026-11-09)
  const [reportForm, setReportForm] = useState<ReportMode>("간략");
  const [funding, setFunding] = useState<FundingType>("수탁");
  const [templateMode, setTemplateMode] = useState<TemplateMode | null>(null);
  // 양식함에서 고른 양식 — 파일은 올린 파일과 똑같이 refFiles 맨 앞에 놓고, 무엇을 골랐는지만 따로 기억한다
  const [pickedForm, setPickedForm] = useState<{ id: string; file: File } | null>(null);
  const planResearch = useBoolPref(PREF_PLAN_RESEARCH, false);
  const [phase, setPhase] = useState<"" | "create" | "upload">("");
  // 정산·결과보고 자료(여러 개) — 사업계획서·집행 집계표·통장거래내역·실적 메모
  const [materials, setMaterials] = useState<File[]>([]);
  // 자료 업로드 진행 — 한 파일씩 올리므로 몇 번째인지 보여 준다
  const [progress, setProgress] = useState("");

  const kind = form.kind;
  const isOfficial = kind === "official";
  /** 정산·결과보고 — 제출 공문의 수신(위탁기관)과 전결을 공문처럼 받는다 */
  const isCloseout = kind === "closeout";
  /**
   * **"공문이 아니다" 와 "사업이다" 는 다르다.** 업무보고가 생기기 전에는 같았고, 그래서 이 폼의
   * `!isOfficial` 가지에는 사업계획서 갱신 파이프라인의 것(자동 실행·"기존 사업계획서"·보충 조사)이
   * 들어 있다. 공문 전용 입력(수신유형·전결·용도)은 `isOfficial` 로 막혀 업무보고에 새지 않지만,
   * 그 반대편은 막아 주는 것이 없다 — 사업 전용인 자리는 여기서 `isProgram` 으로 좁힌다.
   */
  const isProgram = kind === "program";
  /** 양식 맞춰 쓰기 — 첫 파일이 고쳐 쓸 한글 양식(hwpx·hwp), 나머지는 참고 문서. 지시(주제)가 꼭 있어야 한다 */
  const isTemplate = kind === "template";
  const templateOk = !!refFile && /\.(hwpx|hwp)$/i.test(refFile.name);
  const set = <K extends keyof NewProjectInput>(k: K, v: NewProjectInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setContact = (k: keyof NewProjectInput["contact"], v: string) => setForm((f) => ({ ...f, contact: { ...f.contact, [k]: v } }));
  // with an uploaded 기존 사업계획서 the title/topic can be derived from the file + 변경 사항; the contact is always needed for the documents
  const contactOk = !!(form.contact.부서명.trim() && form.contact.전화.trim() && form.contact.이메일.trim());
  const recipientOk = recipientKind === "내부결재" || !!recipient.trim();
  // 본부 없는 실·단(경영기획실)에는 본부장 전결이 없다 — 부서를 못 찾으면 기관 기본 결재라인에
  // 본부장이 있으므로 그대로 둔다. 고르고 나서 부서를 바꿔 없어진 단계는 기본값으로 읽는다.
  const unit = findUnit(form.contact.부서명);
  const levels = DELEGATION_LEVELS.filter((l) => l !== "본부장" || !unit || !!unit.division);
  const 전결: DelegationLevel = levels.includes(delegation) ? delegation : DEFAULT_DELEGATION;
  const 결재란 = approvalLineUpTo(form.contact.부서명, 전결) ?? approvalLineFor(form.contact.부서명);
  const 발신명의 = senderTitleFor(결재란[결재란.length - 1], form.contact.부서명);
  // 공문에 파일이 붙으면 내용을 그 문서로 대신할 수 있다. 제목은 그래도 필수다 —
  // 공문 제목은 담당자가 정할 일이고, 잘못 유도한 제목이 문서 첫 줄에 그대로 박힌다.
  // 업무보고에 필요한 것은 제목과 담당 연락처뿐이다 — 수신도 전결도 없고, 보고 내용은
  // 붙인 문서나 지시로 채운다(비워 두면 제목에서 주제를 만든다. 아래 submit 의 topic).
  const valid = isOfficial
    ? contactOk && recipientOk && !!form.title.trim() && (!!form.topic.trim() || !!refFile)
    : isCloseout
      ? contactOk && !!form.title.trim() && (funding === "자체" || !!recipient.trim())
      : isProgram
      ? contactOk && (refFile ? true : !!(form.title.trim() && form.topic.trim()))
      : isTemplate
        ? contactOk && !!form.title.trim() && templateOk && !!templateMode && !!form.topic.trim()
        : contactOk && !!form.title.trim();
  const missing = isOfficial
    ? [
        ...(!form.title.trim() ? ["제목"] : []),
        ...(!recipientOk ? [RECIPIENT_KEY[recipientKind]] : []),
        ...(!form.topic.trim() && !refFile ? ["공문 내용"] : []),
        ...(!form.contact.부서명.trim() ? ["부서명"] : []),
        ...(!form.contact.전화.trim() ? ["전화"] : []),
        ...(!form.contact.이메일.trim() ? ["이메일"] : []),
      ]
    : isCloseout
      ? [
          ...(!form.title.trim() ? ["사업명"] : []),
          ...(funding === "수탁" && !recipient.trim() ? ["수신(위탁기관)"] : []),
          ...(!form.contact.부서명.trim() ? ["부서명"] : []),
          ...(!form.contact.전화.trim() ? ["전화"] : []),
          ...(!form.contact.이메일.trim() ? ["이메일"] : []),
        ]
    : isTemplate
      ? [
          ...(!form.title.trim() ? ["제목"] : []),
          ...(!refFile ? ["양식 파일"] : !templateOk ? ["양식(첫 파일은 hwpx·hwp)"] : []),
          ...(!templateMode ? ["양식 쓰임"] : []),
          ...(!form.topic.trim() ? ["고칠 내용(지시)"] : []),
          ...(!form.contact.부서명.trim() ? ["부서명"] : []),
          ...(!form.contact.전화.trim() ? ["전화"] : []),
          ...(!form.contact.이메일.trim() ? ["이메일"] : []),
        ]
    : !isProgram
      ? [
          ...(!form.title.trim() ? ["제목"] : []),
          ...(!form.contact.부서명.trim() ? ["부서명"] : []),
          ...(!form.contact.전화.trim() ? ["전화"] : []),
          ...(!form.contact.이메일.trim() ? ["이메일"] : []),
        ]
      : [
          ...(!refFile && !form.title.trim() ? ["제목"] : []),
          ...(!refFile && !form.topic.trim() ? ["주제"] : []),
          ...(!form.contact.부서명.trim() ? ["부서명"] : []),
          ...(!form.contact.전화.trim() ? ["전화"] : []),
          ...(!form.contact.이메일.trim() ? ["이메일"] : []),
        ];

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const contact = { ...form.contact };
      if (!contact.담당자?.trim()) delete contact.담당자;
      if (!contact.우편주소?.trim()) delete contact.우편주소;
      if (!contact.우편번호?.trim()) delete contact.우편번호;
      if (!contact.전송?.trim()) delete contact.전송;
      if (!contact.홈페이지?.trim()) delete contact.홈페이지;
      // 수신유형·수신(자)는 topic 이 아니라 contact 에 얹는다(스펙 §5.4) — topic 은 공문 내용만 담는다
      if (isOfficial) {
        contact.수신유형 = recipientKind;
        contact.전결 = 전결;
        contact.공개구분 = disclosure;
        if (recipientKind === "수신자") contact.수신 = recipient.trim();
        else if (recipientKind === "수신자참조") contact.수신자 = recipient.trim();
        // 파일이 없으면 키 자체를 넣지 않는다 — 용도는 붙인 문서가 있을 때만 뜻이 있다
        if (refFile) contact.참고문서용도 = refRole;
      }
      // 업무보고 형태는 contact 에 얹는다(공문의 수신유형과 같은 길) — 프롬프트가 읽어 에이전트에 넘긴다
      if (kind === "report") contact.보고형태 = reportForm;
      if (isTemplate && templateMode) contact.양식쓰임 = templateMode;
      // 정산·결과보고: 제출 공문은 늘 위탁기관 한 곳에 보낸다(실문서 457건 중 수신자참조 0건 — closeout-cover.md §A)
      // 자체사업은 위탁기관이 없다 — 제출 공문이 없으니 수신·전결·공개구분도 싣지 않는다
      if (isCloseout) {
        contact.사업구분 = funding;
        if (funding === "수탁") {
          contact.수신유형 = "수신자";
          contact.수신 = recipient.trim();
          contact.전결 = 전결;
          contact.공개구분 = disclosure;
        }
      }
      setPhase("create");
      // 파일 이름을 제목으로 삼는 것은 사업계획서 갱신의 편의다 — 공문·업무보고는 제목이 필수다
      const baseName = isProgram && refFile ? refFile.name.replace(/\.[A-Za-z0-9]+$/, "") : "";
      const title = form.title.trim() || baseName;
      // topic 은 서버에서 한 글자 이상이라야 한다(app/api/projects/route.ts createSchema).
      // 공문에서 내용 칸을 비우고 파일로 대신했을 때는 그 사실을 한 줄로 적어 준다 — 용도별 지시와
      // 파일 경로는 프롬프트의 "참고 문서(용도: …)" 줄이 따로 싣는다.
      const topic = isOfficial
        ? form.topic.trim() || (refFile ? `첨부한 ${REFERENCE_DOC_TITLE[refRole]}(${refLabel})의 내용으로 공문을 작성` : "")
        : isCloseout
          ? form.topic.trim() || (funding === "자체" ? `「${title}」 결과보고 — 내용은 올린 자료로 작성` : `「${title}」 결과 및 정산보고 — 내용은 올린 자료로 작성`)
          : isProgram
          ? form.topic.trim() || (refFile ? `기존 사업계획서(${refLabel})를 기준으로 갱신${changes.trim() ? ` — 바뀌는 내용: ${changes.trim()}` : ""}` : "")
          : // 업무보고는 주제를 묻지 않으므로 비어 있을 수 있다. 서버는 한 글자 이상을 요구하므로
            // 제목에서 만든다 — "기존 사업계획서를 갱신" 은 업무보고에 쓰면 안 되는 말이다.
            form.topic.trim() ||
            (refFile ? `첨부한 ${REFERENCE_DOC_TITLE[DEFAULT_REFERENCE_ROLE]}(${refLabel})의 내용으로 「${title}」 주요업무보고를 작성` : `「${title}」 주요업무보고 작성`);
      // 지역은 묻지 않는다 — DB 칸(region)은 남겨 두고 늘 빈 값을 넣는다
      const p = await api.createProject({ ...form, region: "", title, topic, contact });
      // 실제로 쓰인 연락처가 다음 프로젝트의 기본값이 된다(브라우저에만 담는다)
      saveContactPref(form.contact);
      if (isCloseout && materials.length) {
        setPhase("upload");
        const up = await api.uploadMaterials(p.id, materials, (done, total, name) => setProgress(done < total ? `${done + 1}/${total} ${name}` : ""));
        // 형식을 받지 않는 파일(카드뉴스 html 등)만 빠졌으면 알리기만 하고 계속한다. 서버 연결이 끊겨
        // 자료가 통째로 빠졌을 때만 자동 실행을 멈춘다(빠진 자료로 원장을 만들지 않게).
        const lost = up.errors.filter((e) => !/지원하지 않는 파일 형식|압축 파일 안의 압축/.test(e.message));
        if (up.errors.length && !lost.length && up.materials.length) {
          setError(`다음 파일은 형식을 받지 않아 건너뛰었습니다(나머지는 올렸습니다): ${up.errors.map((e) => e.name.split("/").pop()).join(", ")}`);
          await api.runStage(p.id, "ledger", { autoChain: true, afterScan: true });
          setTimeout(() => onCreated(p), 3000);
          return;
        }
        if (up.errors.length) {
          setError(`프로젝트는 만들었지만 다음 자료를 읽지 못했습니다 — 프로젝트 화면에서 다시 올려 주세요: ${up.errors.map((e) => `${e.name}(${e.message})`).join(", ")}`);
          setTimeout(() => onCreated(p), 4000);
          return;
        }
        // 자료를 올렸으면 늘 이어서 돌린다 — 수탁은 정산자료→…→제출 공문, 자체는 결과보고서까지(stagesOf 가 정한다).
        // 스캔 PDF 글자 인식이 남았으면 서버가 끝나기를 기다렸다가 시작한다(afterScan).
        await api.runStage(p.id, "ledger", { autoChain: true, afterScan: true });
      }
      if (refFile && !isCloseout) {
        setPhase("upload");
        // 공문·업무보고에는 research 단계가 없다 — 자동 실행을 걸 곳이 없으므로 늘 false 로 보낸다
        // (라우트도 같은 게이트를 둔다: app/api/projects/[id]/reference/route.ts:48).
        try {
          await api.uploadReference(p.id, refFiles, isTemplate ? "" : changes, isProgram ? autoRun : false, planResearch, (done, total, name) =>
            setProgress(done < total ? `${done + 1}/${total} ${name}` : ""),
          );
        } catch (e) {
          // 반쯤 만든 프로젝트를 남기지 않는다 — 남기면 다시 누를 때 같은 프로젝트가 또 생겼다(2026-11-16 실패한 공문 프로젝트 3건)
          await api.deleteProject(p.id).catch(() => undefined);
          const name = e instanceof ApiError ? (e.body as { fileName?: string } | undefined)?.fileName : undefined;
          setFailedRef(name ?? null);
          setError(`${errorMessage(e)} — 그래서 프로젝트를 만들지 않았습니다.${name ? " 이 파일을 빼고 다시 만들거나, 다른 파일(한글·워드 원본)로 바꿔 올려 주세요." : " 다시 시도해 주세요."}`);
          return;
        }
        // 양식 맞춰 쓰기는 단계가 하나뿐이다 — 올리자마자 시작한다(지시는 이미 받았다)
        if (isTemplate) {
          if (pickedForm && refFile === pickedForm.file) rememberForm(pickedForm.id);
          await api.runStage(p.id, "template");
        }
      }
      onCreated(p);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setPhase("");
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="새 프로젝트"
      description={KIND_HINT[kind]}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            취소
          </Button>
          {!valid ? <span className="mr-2 self-center text-[11px] text-slate-500">입력 필요: {missing.join(", ")}</span> : null}
          <Button variant="primary" onClick={() => void submit()} disabled={!valid} loading={busy} title={valid ? undefined : `입력 필요: ${missing.join(", ")}`}>
            {phase === "upload" ? (progress ? `자료 올리는 중 ${progress.split(" ")[0]}…` : "업로드·분석 중…") : (isProgram && refFile && autoRun) || (isCloseout && materials.length) ? "만들고 자동 실행" : isTemplate ? "만들고 실행" : "만들기"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="종류">
          <div className="flex flex-wrap gap-2">
            {PROJECT_KINDS.map((k) => (
              <label
                key={k}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs",
                  kind === k ? "border-sky-500 bg-sky-50 text-sky-900" : "border-slate-300 text-slate-700 hover:bg-slate-50",
                )}
              >
                <input type="radio" name="kind" className="h-3.5 w-3.5" checked={kind === k} onChange={() => set("kind", k)} />
                {/* 줄이 넘쳐도 "결과·정/산" 처럼 종류 이름이 쪼개지지 않게 */}
                <span className="shrink-0 whitespace-nowrap font-semibold">{KIND_LABEL[k]}</span>
                <span className="text-slate-500">{KIND_HINT[k]}</span>
              </label>
            ))}
          </div>
        </Field>
        <Field
          label={isCloseout ? "사업명" : "제목"}
          id="title"
          required={!isProgram || !refFile}
          hint={
            isCloseout
              ? "교부결정서의 사업명 그대로 — 「」 없이. 결과보고서·정산보고서·공문 제목이 여기서 만들어집니다"
              : isProgram && refFile
                ? "비우면 파일 이름을 제목으로 씁니다"
                : isOfficial
                  ? "공문의 제목 칸에 그대로 들어갑니다"
                  : isTemplate
                    ? "프로젝트 목록과 내려받는 파일 이름에 쓰입니다"
                  : !isProgram
                    ? "표지에 나가는 유일한 글자입니다"
                    : undefined
          }
        >
          <Input
            id="title"
            name="title"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            autoComplete="off"
            autoFocus
          />
        </Field>
        {kind === "report" && (
          <Field label="보고 형태" id="reportForm" required hint={REPORT_MODE_HINT[reportForm]}>
            <div className="flex flex-wrap items-center gap-2">
              {REPORT_MODES.map((m) => (
                <label
                  key={m}
                  className={`flex cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-xs ${
                    reportForm === m ? "border-sky-500 bg-sky-50 text-sky-900" : "border-slate-300 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <input type="radio" name="reportForm" className="h-3.5 w-3.5" checked={reportForm === m} onChange={() => setReportForm(m)} />
                  <span className="font-semibold">{REPORT_MODE_LABEL[m]}</span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              부서에서 쓰는 한글 양식 모양 그대로 써야 하면{" "}
              <button type="button" className="text-sky-700 underline" onClick={() => set("kind", "template")}>
                양식 맞춰 쓰기
              </button>
              로 만드세요 — 양식함에서 고르거나 가진 파일을 올립니다.
            </p>
          </Field>
        )}
        {(isProgram || isCloseout) && (
          <p className="-mt-2 text-[11px] text-slate-500">
            기관 표준 서식으로 만듭니다. 부서에서 쓰는 다른 양식으로 써야 하면{" "}
            <button type="button" className="text-sky-700 underline" onClick={() => set("kind", "template")}>
              양식 맞춰 쓰기
            </button>
            에서 양식을 고르세요.
          </p>
        )}
        {isOfficial ? (
          <>
            <div className="grid grid-cols-[10rem_9rem_1fr] gap-4">
              <Field label="수신유형" id="recipientKind" required>
                <Select id="recipientKind" name="recipientKind" value={recipientKind} onChange={(e) => setRecipientKind(e.target.value as RecipientKind)}>
                  {RECIPIENT_KINDS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </Field>
              {recipientKind === "내부결재" ? (
                <div className="self-end pb-2 text-[11px] text-slate-500">내부결재는 수신 대상 없이 &ldquo;내부결재&rdquo;로 찍힙니다.</div>
              ) : (
                <Field label={RECIPIENT_KEY[recipientKind]} id="recipient" required hint={recipientKind === "수신자참조" ? "여럿이면 쉼표로 구분" : undefined}>
                  <Input
                    id="recipient"
                    name="recipient"
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    autoComplete="off"
                  />
                </Field>
              )}
            </div>
            <div className="grid grid-cols-[10rem_1fr] gap-4">
              <Field label="전결" id="delegation" required>
                <Select id="delegation" name="delegation" value={전결} onChange={(e) => setDelegation(e.target.value as DelegationLevel)}>
                  {levels.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="공개구분" id="disclosure" required>
                <Select id="disclosure" name="disclosure" value={disclosure} onChange={(e) => setDisclosure(e.target.value as DisclosureKind)}>
                  {DISCLOSURE_KINDS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="self-end pb-2 text-[11px] text-slate-500">
                결재란 {결재란.join(" · ")} / 발신명의 {발신명의 ?? "(부서명을 적으면 정해집니다)"}
                {unit && !unit.division ? ` — ${unit.name}은 원장 직속이라 본부장 전결이 없습니다` : ""}
              </div>
            </div>
            <Field
              label="공문 내용"
              id="body"
              required={!refFile}
              hint={refFile ? "비우면 아래에 올린 문서의 내용으로 씁니다" : "자유 서술 — 용건, 근거, 기한, 제출 방법 등. 에이전트가 항목 위계를 세워 기안문으로 씁니다"}
            >
              <Textarea
                id="body"
                name="body"
                rows={5}
                value={form.topic}
                onChange={(e) => set("topic", e.target.value)}
                autoComplete="off"
              />
            </Field>
          </>
        ) : isCloseout ? (
          <>
            <Field label="사업 구분" id="funding" required hint={FUNDING_HINT[funding]}>
              <div className="flex gap-2">
                {FUNDING_TYPES.map((f) => (
                  <label
                    key={f}
                    className={`flex cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-xs ${
                      funding === f ? "border-sky-500 bg-sky-50 text-sky-900" : "border-slate-300 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input type="radio" name="funding" className="h-3.5 w-3.5" checked={funding === f} onChange={() => setFunding(f)} />
                    <span className="font-semibold">{FUNDING_LABEL[f]}</span>
                  </label>
                ))}
              </div>
            </Field>
            <div className={cn("grid grid-cols-[1fr_9rem_8rem] gap-4", funding === "자체" && "hidden")}>
              <Field label="수신(위탁기관)" id="recipient" required hint="제출 공문의 수신(위탁기관)">
                <Input id="recipient" name="recipient" value={recipient} onChange={(e) => setRecipient(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="전결" id="delegation" required>
                <Select id="delegation" name="delegation" value={전결} onChange={(e) => setDelegation(e.target.value as DelegationLevel)}>
                  {levels.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="공개구분" id="disclosure" required>
                <Select id="disclosure" name="disclosure" value={disclosure} onChange={(e) => setDisclosure(e.target.value as DisclosureKind)}>
                  {DISCLOSURE_KINDS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field
              label="사업 내용·실적 메모"
              id="topic"
              hint="자유 서술(선택) — 자료에 없는 사실만 적으면 됩니다: 사업기간, 행사 일시·장소·참석 인원, 지원 기업 수, 만족도, 상담·계약 실적, 집행잔액이 생긴 이유 등. 적지 않은 수치는 만들어 넣지 않습니다"
            >
              <Textarea
                id="topic"
                name="topic"
                rows={5}
                value={form.topic}
                onChange={(e) => set("topic", e.target.value)}
                autoComplete="off"
              />
            </Field>
          </>
        ) : isProgram ? (
          <>
            <Field label="주제" id="topic" hint={refFile ? "비우면 기존 계획서와 바뀌는 내용으로 채웁니다" : "자유 서술 — 목적, 대상, 지원 내용, 예산 규모 등"} required={!refFile}>
              <Textarea id="topic" name="topic" rows={5} value={form.topic} onChange={(e) => set("topic", e.target.value)} autoComplete="off" />
            </Field>
            {/* 지역 칸은 없앴다(2026-11-16) — 사업 대상 지역은 주제·계획서의 지원대상에 적혀 있다 */}
            <div className="grid grid-cols-2 gap-4">
              <Field label="주관기관" id="organizer">
                <Input id="organizer" name="organizer" value={form.organizer} onChange={(e) => set("organizer", e.target.value)} autoComplete="off" />
              </Field>
            </div>
          </>
        ) : isTemplate ? (
          <>
          <Field label="양식 쓰임" id="templateMode" required hint={templateMode ? TEMPLATE_MODE_HINT[templateMode] : "올린 양식을 어떻게 쓸지 고르세요"}>
            <div className="flex gap-2">
              {TEMPLATE_MODES.map((m) => (
                <label
                  key={m}
                  className={`flex cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-xs ${
                    templateMode === m ? "border-sky-500 bg-sky-50 text-sky-900" : "border-slate-300 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <input type="radio" name="templateMode" className="h-3.5 w-3.5" checked={templateMode === m} onChange={() => setTemplateMode(m)} />
                  <span className="font-semibold">{m === "고쳐 쓰기" ? "고쳐 쓰기 (같은 문서 갱신)" : "새로 쓰기 (모양만 빌림)"}</span>
                </label>
              ))}
            </div>
          </Field>
          <Field
            label={templateMode === "새로 쓰기" ? "쓸 내용(지시)" : "고칠 내용(지시)"}
            id="topic"
            required
            hint={templateMode === "새로 쓰기" ? "무엇을 어떤 자료로 정리할지 — 분량·구성은 자료에 맞추고, 양식에서는 모양만 따옵니다" : "무엇을 어떤 자료대로 고칠지 — 범위를 정하면 그 밖은 바꾸지 않고, 양식 모양은 그대로 둡니다"}
          >
            <Textarea
              id="topic"
              name="topic"
              rows={5}
              value={form.topic}
              onChange={(e) => set("topic", e.target.value)}
              autoComplete="off"
            />
          </Field>
          </>
        ) : (
          // 업무보고에는 지역·주관기관이 없다(표지에 나가는 글자는 제목뿐이다). 보고 내용도
          // 비워 둘 수 있다 — 붙인 문서나 단계 화면의 추가 지시로 채운다.
          <Field label="보고 내용" id="topic" hint={refFile ? "비우면 아래에 올린 문서의 내용으로 씁니다" : "자유 서술 — 보고 대상, 대상 기간, 다룰 장(章), 넣어야 할 실적 등"}>
            <Textarea
              id="topic"
              name="topic"
              rows={5}
              value={form.topic}
              onChange={(e) => set("topic", e.target.value)}
              autoComplete="off"
            />
          </Field>
        )}
        {/* 양식 맞춰 쓰기에서는 양식 고르기가 먼저다 — 대개 이미 채워져 있는 연락처를 그 아래로 내린다 */}
        <fieldset className={cn("rounded-md border border-slate-200 p-3", isTemplate && "order-last")}>
          <legend className="px-1 text-xs font-semibold text-slate-600">{isOfficial ? "처리과·담당 연락처" : "담당 연락처"}</legend>
          {isOfficial ? <p className="mb-2 text-[11px] text-slate-500">부서명은 공문의 처리과가 되고(결재라인·발신명의가 여기서 정해집니다), 전화·전송(팩스)·이메일·우편번호·우편주소·홈페이지는 결문 연락처에 그대로 찍힙니다. 비우면 그 칸도 빕니다.</p> : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="부서명" id="organization" required>
              <Input id="organization" name="organization" value={form.contact.부서명} onChange={(e) => setContact("부서명", e.target.value)} autoComplete="organization" />
            </Field>
            <Field label="담당자" id="name">
              <Input id="name" name="name" value={form.contact.담당자 ?? ""} onChange={(e) => setContact("담당자", e.target.value)} autoComplete="name" />
            </Field>
            <Field label="전화" id="tel" required>
              <Input id="tel" name="tel" type="tel" value={form.contact.전화} onChange={(e) => setContact("전화", e.target.value)} autoComplete="tel" />
            </Field>
            <Field label={isOfficial ? "전송(팩스)" : "전송"} id="fax">
              <Input id="fax" name="fax" type="tel" value={form.contact.전송 ?? ""} onChange={(e) => setContact("전송", e.target.value)} autoComplete="fax" />
            </Field>
            <Field label="이메일" id="email" required>
              <Input id="email" name="email" type="email" value={form.contact.이메일} onChange={(e) => setContact("이메일", e.target.value)} autoComplete="email" />
            </Field>
            <Field label="우편번호" id="postal-code">
              <Input id="postal-code" name="postal-code" value={form.contact.우편번호 ?? ""} onChange={(e) => setContact("우편번호", e.target.value)} autoComplete="postal-code" />
            </Field>
            <Field label="주소" id="street-address" className="col-span-2">
              <Input id="street-address" name="street-address" placeholder="근무지 주소 — 본원(구미)·북부지소(안동)·동부지소(포항)" value={form.contact.우편주소 ?? ""} onChange={(e) => setContact("우편주소", e.target.value)} autoComplete="street-address" />
            </Field>
            {isOfficial ? (
              <Field label="홈페이지" id="url" className="col-span-2" hint="비우면 결문의 그 칸도 빕니다 — 참고 공문도 비워 둡니다">
                <Input id="url" name="url" type="url" value={form.contact.홈페이지 ?? ""} onChange={(e) => setContact("홈페이지", e.target.value)} autoComplete="url" />
              </Field>
            ) : null}
          </div>
        </fieldset>
        {isCloseout ? (
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-600">자료 올리기</legend>
            <p className="mb-2 text-[11px] text-slate-500">
              사업계획서(교부결정서), 예산집행 집계표, 통장거래내역, 지출결의 내려받기, 행사 결과 메모 등을 함께 올리세요. 엑셀은 양식이 달라도 됩니다 — 정산자료 단계가 읽어 원장으로 옮기고, 합계·집행률·반납액은 프로그램이 계산합니다. 나중에 프로젝트 화면에서 더 올릴 수 있습니다.
            </p>
            <div className="grid gap-2">
              <label className="flex cursor-pointer items-center gap-2 rounded border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50">
                <Upload className="h-4 w-4 text-slate-400" />
                <span className="flex-1 truncate">파일 선택(여러 개) — 압축(.zip)도 됩니다 · .xlsx .xls .csv .hwp .hwpx .pdf .docx .png .jpg</span>
                <input
                  id="materials"
                  name="materials"
                  type="file"
                  multiple
                  className="hidden"
                  accept={MATERIAL_ACCEPT}
                  onChange={(e) => {
                    const picked = Array.from(e.target.files ?? []);
                    setMaterials((cur) => [...cur.filter((c) => !picked.some((p) => p.name === c.name)), ...picked]);
                    e.target.value = "";
                  }}
                />
              </label>
              {materials.length ? (
                <ul className="grid gap-1 text-xs text-slate-700">
                  {materials.map((m) => (
                    <li key={m.name} className="flex items-center gap-2 rounded bg-slate-50 px-2 py-1">
                      <span className="flex-1 truncate">{m.name}</span>
                      <span className="text-slate-400">{Math.max(1, Math.round(m.size / 1024))} KB</span>
                      <button type="button" aria-label={`${m.name} 빼기`} className="rounded p-0.5 text-slate-400 hover:text-red-600" onClick={() => setMaterials((cur) => cur.filter((c) => c !== m))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {progress ? <p className="text-[11px] text-sky-700">올리는 중 {progress} — PDF는 글자를 읽느라 파일마다 몇 초씩 걸립니다</p> : null}
            </div>
          </fieldset>
        ) : null}
        {/* 공문·업무보고에도 파일을 붙인다 — 같은 업로드 경로를 쓰되 용도는 공문만 묻고(업무보고는 언제나
            근거자료다), 자동 실행은 걸지 않는다(둘 다 조사 단계가 없다). 정산·결과보고는 위의 자료함을 쓴다 */}
        <fieldset className={cn("rounded-md border border-slate-200 p-3", isCloseout && "hidden")}>
          <legend className="px-1 text-xs font-semibold text-slate-600">{isProgram ? "기존 사업계획서로 시작 (선택)" : isTemplate ? "양식과 참고 문서 (필수)" : "관련 문서 첨부 (선택)"}</legend>
          <p className="mb-2 text-[11px] text-slate-500">
            {isOfficial
              ? "관련 문서를 올리면 그 내용을 읽고 공문을 씁니다. 주제 칸을 길게 적는 대신 파일로 대신할 수 있고, 여러 개를 올리면 모두 읽습니다."
              : isTemplate
                ? "양식함에서 고르거나 가진 파일을 올리세요. 첫 파일이 양식입니다(한글 hwpx·hwp — 모양은 그대로 두고 글자만 바꿉니다). 나머지는 새 내용의 근거가 되는 참고 문서입니다(hwp·hwpx·pdf·docx·엑셀 xlsx·xls·csv — 월별 현황처럼 수치가 바뀌는 보고는 엑셀을 함께 올리세요)."
              : isProgram
                ? "지난해 사업계획서(hwp·hwpx·pdf·docx)를 올리고 바뀌는 내용을 적으면, 그 계획서를 기준으로 조사 → 사업계획서 → 공고문 → 보도자료를 자동으로 만듭니다. 여러 개를 올리면 첫 파일을 기존 사업계획서로 보고 나머지는 참고 문서로 함께 읽습니다."
                : "지난 보고서나 실적 자료를 올리면 그 내용을 읽고 업무보고를 씁니다(여러 개 가능). 지난 연도 표기는 이번 보고 기준으로 고쳐 씁니다."}
          </p>
          <div className="grid gap-3">
            {isTemplate ? (
              <FormPicker
                current={refFile}
                pickedId={pickedForm && refFile === pickedForm.file ? pickedForm.id : null}
                onPick={(id, file) => {
                  // 앞서 고른 양식은 새 양식으로 바꾸고, 직접 올린 파일은 참고 문서로 남긴다
                  setRefFiles((cur) => [file, ...cur.filter((c) => c !== pickedForm?.file && c.name !== file.name)]);
                  setPickedForm({ id, file });
                  // 양식함에서 고른 것은 대개 다른 사업의 문서라 모양만 빌린다 — 이미 고른 쓰임은 바꾸지 않는다
                  setTemplateMode((m) => m ?? "새로 쓰기");
                }}
                onAdded={(id, file) => setPickedForm({ id, file })}
              />
            ) : null}
            <label className="flex cursor-pointer items-center gap-2 rounded border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4 text-slate-400" />
              <span className="flex-1 truncate">{refFiles.length ? `파일 더 올리기 (${refFiles.length}개 골랐음)` : "파일 선택(여러 개 가능) — .hwp .hwpx .pdf .docx .xlsx .xls .csv .md .txt"}</span>
              <input
                id="referenceFile"
                name="referenceFile"
                type="file"
                multiple
                className="hidden"
                accept=".hwp,.hwpx,.pdf,.docx,.xlsx,.xls,.csv,.md,.txt"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  // 같은 이름은 새로 고른 것으로 바꾸고, 나머지는 고른 순서대로 뒤에 쌓는다 — 다시 골라도 앞의 것이 사라지지 않는다
                  setRefFiles((cur) => [...cur.filter((c) => !picked.some((n) => n.name === c.name)), ...picked]);
                  e.target.value = "";
                }}
              />
            </label>
            {refFiles.length ? (
              <ul className="grid gap-1 text-xs text-slate-700">
                {refFiles.map((f, i) => (
                  <li key={f.name} className="flex items-center gap-2 rounded bg-slate-50 px-2 py-1">
                    {isProgram || isTemplate ? (
                      <span className={cn("shrink-0 rounded px-1 text-[10px] font-semibold", i === 0 ? "bg-sky-100 text-sky-800" : "bg-slate-200 text-slate-600")}>{i === 0 ? (isTemplate ? "양식" : "기존 계획서") : "참고"}</span>
                    ) : null}
                    <span className="flex-1 truncate">{f.name}</span>
                    {isTemplate && i > 0 && /\.(hwpx|hwp)$/i.test(f.name) ? (
                      <button type="button" className="shrink-0 rounded px-1 text-[10px] text-sky-700 hover:bg-sky-50" onClick={() => setRefFiles((cur) => [f, ...cur.filter((c) => c !== f)])}>
                        양식으로
                      </button>
                    ) : null}
                    <span className="text-slate-400">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                    <button type="button" aria-label={`${f.name} 빼기`} className="rounded p-0.5 text-slate-400 hover:text-red-600" onClick={() => setRefFiles((cur) => cur.filter((c) => c !== f))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {progress ? <p className="text-[11px] text-sky-700">올리는 중 {progress} — hwp·pdf는 글자를 읽느라 파일마다 몇 초씩 걸립니다</p> : null}
            {refFile ? (
              <>
                {isOfficial ? (
                  <Field label={refFiles.length > 1 ? "이 문서들의 용도 (모두 같은 용도로 읽습니다)" : "이 문서의 용도"}>
                    <div className="flex flex-wrap gap-2">
                      {REFERENCE_ROLES.map((r) => (
                        <div
                          key={r}
                          className={cn(
                            "flex items-center gap-2 rounded-md border px-3 py-2 text-xs",
                            refRole === r ? "border-sky-500 bg-sky-50 text-sky-900" : "border-slate-300 text-slate-700 hover:bg-slate-50",
                          )}
                        >
                          <input id={`refRole-${r}`} name="refRole" type="radio" className="h-3.5 w-3.5" checked={refRole === r} onChange={() => setRefRole(r)} />
                          <label htmlFor={`refRole-${r}`} className="cursor-pointer font-semibold">
                            {REFERENCE_ROLE_UI[r].표시}
                          </label>
                        </div>
                      ))}
                    </div>
                  </Field>
                ) : null}
                {/* 업무보고는 용도를 묻지 않으므로 이름도 기본 용도의 것을 쓴다 — 이 label 은
                    프롬프트의 줄 이름이자 base-plan.md 의 절 제목이다(lib/contracts.ts 가 단일 출처). */}
                {isTemplate ? null : (
                <Field
                  label={isProgram ? "이번에 바뀌는 내용" : REFERENCE_CHANGES_LABEL[isOfficial ? refRole : DEFAULT_REFERENCE_ROLE]}
                  id="changes"
                  hint={
                    isOfficial
                      ? REFERENCE_ROLE_UI[refRole].hint
                      : isProgram
                        ? "연도·기간·규모·금액·일정 등 달라지는 점"
                        : "이 문서에서 무엇을 가져다 쓸지"
                  }
                >
                  <Textarea
                    id="changes"
                    name="changes"
                    rows={3}
                    value={changes}
                    onChange={(e) => setChanges(e.target.value)}
                  />
                </Field>
                )}
                {/* 자동 실행은 조사 → 보도자료 파이프라인의 것이다 — 공문·업무보고에는 그 단계가 없어 아예 그리지 않는다 */}
                {isProgram ? (
                  <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                    <label className="flex items-center gap-1">
                      <input id="autoRun" name="autoRun" type="checkbox" className="h-3.5 w-3.5" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} />
                      만든 뒤 조사부터 보도자료까지 자동 실행
                    </label>
                    <label className="flex items-center gap-1" title="사업계획서 작성 중 근거가 부족하면 조사 에이전트로 보충 조사합니다(최대 2회). 이 설정은 기억되어 이후 실행에도 적용됩니다">
                      <input id="supplementalResearch" name="supplementalResearch" type="checkbox" className="h-3.5 w-3.5" checked={planResearch} onChange={(e) => writePref(PREF_PLAN_RESEARCH, e.target.checked)} />
                      계획서 보충 조사
                    </label>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </fieldset>
        {error ? (
          <div className="rounded bg-red-50 p-2 text-xs text-red-700">
            <p>{error}</p>
            {failedRef && refFiles.some((f) => f.name === failedRef) ? (
              <button
                type="button"
                className="mt-1 rounded border border-red-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                onClick={() => {
                  setRefFiles((cur) => cur.filter((f) => f.name !== failedRef));
                  setFailedRef(null);
                  setError(null);
                }}
              >
                「{failedRef}」 빼기
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

export function ProjectList() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [toDelete, setToDelete] = useState<ProjectDTO | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteProject(toDelete.id);
      setToDelete(null);
      setProjects((list) => (list ? list.filter((p) => p.id !== toDelete.id) : list));
    } catch (e) {
      setDeleteError(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  // fetch on mount and whenever the user asks for a refresh; state only changes in callbacks
  useEffect(() => {
    let active = true;
    api
      .listProjects()
      .then((list) => {
        if (!active) return;
        setProjects(list);
        setError(null);
      })
      .catch((e: unknown) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const reload = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">프로젝트</h1>
          <p className="mt-0.5 text-xs text-slate-500">사업 주제로 조사 노트·사업계획서·공고문·보도자료를 차례로 만들거나, 공문 한 건을 만듭니다.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={reload} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" /> 새로 고침
          </Button>
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> 새 프로젝트
          </Button>
        </div>
      </div>

      {error ? (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          프로젝트 목록을 불러오지 못했습니다: {error}
        </div>
      ) : null}

      {projects === null && !error ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : null}

      {projects && projects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
          <FolderOpen className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm text-slate-600">아직 프로젝트가 없습니다.</p>
          <Button className="mt-4" variant="primary" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> 첫 프로젝트 만들기
          </Button>
        </div>
      ) : null}

      {projects && projects.length > 0 ? (
        <div className="grid gap-3 md:grid-cols-2">
          {projects.map((p) => (
            <div key={p.id} className="relative rounded-lg border border-slate-200 bg-white transition-shadow hover:shadow-md">
              <Link href={`/projects/${p.id}`} className="block p-4 pr-12">
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">{KIND_LABEL[p.kind]}</Badge>
                  <div className="min-w-0 truncate text-sm font-semibold text-slate-900">{p.title}</div>
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">{p.topic}</p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  {p.kind === "closeout" ? (
                    <>
                      <span>부서 {p.contact?.부서명 || "-"}</span>
                      {/* 자체사업은 제출 공문이 없어 수신이 없다 */}
                      {p.contact?.사업구분 === "자체" ? <span>자체사업</span> : <span>수신 {p.contact?.수신 || "-"}</span>}
                    </>
                  ) : p.kind === "program" ? (
                    <>
                      <span>주관 {p.organizer || "-"}</span>
                    </>
                  ) : (
                    /* 처리과는 공문의 말이다 — 업무보고에는 그냥 부서다 */
                    <span>
                      {p.kind === "official" ? "처리과" : "부서"} {p.contact?.부서명 || "-"}
                    </span>
                  )}
                  <span className="ml-auto">{formatDateTime(p.updatedAt || p.createdAt)}</span>
                </div>
              </Link>
              <button
                type="button"
                aria-label="프로젝트 삭제"
                title="프로젝트 삭제"
                className="absolute right-3 top-3 rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                onClick={() => {
                  setDeleteError(null);
                  setToDelete(p);
                }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <Dialog
        open={!!toDelete}
        onClose={() => (deleting ? undefined : setToDelete(null))}
        title="프로젝트 삭제"
        description="작성된 문서와 실행 기록이 모두 지워지며 되돌릴 수 없습니다."
        footer={
          <>
            <Button variant="outline" onClick={() => setToDelete(null)} disabled={deleting}>
              취소
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()} loading={deleting}>
              <Trash2 className="h-4 w-4" /> 삭제
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-800">
          <span className="font-semibold">{toDelete?.title}</span> 프로젝트를 삭제할까요?
        </p>
        {deleteError ? <p className="mt-3 rounded bg-red-50 p-2 text-xs text-red-700">{deleteError}</p> : null}
      </Dialog>

      {open ? (
        <NewProjectDialog
          latest={projects?.[0]}
          onClose={() => setOpen(false)}
          onCreated={(p) => {
            setOpen(false);
            router.push(`/projects/${p.id}`);
          }}
        />
      ) : null}
    </div>
  );
}
