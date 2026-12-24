/**
 * Browser-side API wrappers. All route paths live here so the server contract is in one place.
 * Pure `fetch`; no server imports (this file is bundled into the client).
 */
import type { DocModel } from "@/lib/docmodel/schema";
import type { ExportReportDTO, FormCardDTO, FundingType, ProjectDTO, RunDTO, Stage, TemplateMode } from "@/lib/contracts";
import type { ProjectKind } from "@/lib/kinds";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) } });
  } catch (e) {
    throw new ApiError(0, `서버에 연결할 수 없습니다 (${(e as Error).message}) — 서버 창이 닫혔을 수 있습니다. 바탕화면의 "GEPA 문서 엔지니어링" 아이콘으로 다시 켜 주세요(입력한 내용은 이 창에 그대로 있습니다)`);
  }
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) {
    const msg = typeof body === "object" && body && "error" in body ? String((body as { error: unknown }).error) : typeof body === "string" && body ? body.slice(0, 300) : `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, msg, body);
  }
  return body as T;
}

const json = (v: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(v) });

export interface NewProjectInput {
  /** 문서 종류. 생략하면 서버가 "program" 으로 본다 */
  kind: ProjectKind;
  title: string;
  topic: string;
  region: string;
  organizer: string;
  contact: ProjectDTO["contact"];
}

/** 정산·결과보고 자료 한 건 — lib/closeout/materials.ts MaterialInfo 와 같은 모양 */
export interface MaterialDTO {
  name: string;
  bytes: number;
  readPath: string;
  mode: "text" | "direct";
  note?: string;
}

/** 자료함 — 올해 사업 자료 / 전년도 참고자료(lib/closeout/materials.ts MaterialBox) */
export type MaterialBoxDTO = "materials" | "prior";

function boxQuery(box: MaterialBoxDTO, sep: "?" | "&"): string {
  return box === "materials" ? "" : `${sep}box=${box}`;
}

export interface VersionDTO {
  seq: number;
  source: string;
  createdAt: string;
}

export const stageBase = (projectId: string, stage: Stage) => `/api/projects/${encodeURIComponent(projectId)}/stages/${stage}`;

export interface ProjectDetail {
  project: ProjectDTO;
  runs: RunDTO[];
  /** per-stage summary (present in the current server implementation) */
  stages?: Partial<Record<Stage, { latestRun: RunDTO | null; activeRunId: string | null }>>;
}

export const api = {
  // projects — tolerate both the bare-array and the `{ projects }` envelope
  listProjects: async () => {
    const r = await request<ProjectDTO[] | { projects: ProjectDTO[] }>("/api/projects");
    return Array.isArray(r) ? r : r.projects;
  },
  createProject: async (input: NewProjectInput) => {
    const r = await request<ProjectDTO | { project: ProjectDTO }>("/api/projects", json(input));
    return "project" in r ? r.project : r;
  },
  getProject: (id: string) => request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`),
  /** upload a 기존 사업계획서 (+ 변경 사항); autoRun starts 조사 → … automatically */
  /**
   * 참고 문서 — 여러 파일이면 **한 파일씩** 올린다(자료함과 같은 이유: 한 요청에 다 담으면 hwp·pdf 변환이
   * 길어져 시간 제한에 걸린다). 서버는 부를 때마다 누적하므로(같은 이름은 바뀐다) autoRun 은 마지막 파일에만 건다.
   */
  uploadReference: async (
    id: string,
    files: File | File[],
    changes: string,
    autoRun: boolean,
    supplementalResearch = false,
    onProgress?: (done: number, total: number, name: string) => void,
  ) => {
    const list = Array.isArray(files) ? files : [files];
    if (!list.length) throw new ApiError(400, "올릴 파일이 없습니다");
    let last: { project: ProjectDTO; chars: number; truncated: boolean } | null = null;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      onProgress?.(i, list.length, f.name);
      const fd = new FormData();
      fd.append("file", f);
      fd.append("changes", changes);
      fd.append("autoRun", autoRun && i === list.length - 1 ? "1" : "0");
      fd.append("supplementalResearch", supplementalResearch ? "1" : "0");
      // 실패하면 어느 파일인지 body.fileName 에 싣는다 — 새 프로젝트 화면이 그 파일만 빼고 다시 만들게 한다
      let res: Response;
      try {
        res = await fetch(`/api/projects/${encodeURIComponent(id)}/reference`, { method: "POST", body: fd, headers: { Accept: "application/json" } });
      } catch (e) {
        throw new ApiError(0, `${f.name}: 서버에 연결할 수 없습니다(${errorMessage(e)})`, { fileName: f.name });
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string; project?: ProjectDTO; chars?: number; truncated?: boolean };
      if (!res.ok) throw new ApiError(res.status, body.error ?? `${f.name}: ${res.status} ${res.statusText}`, { ...body, fileName: f.name });
      last = body as { project: ProjectDTO; chars: number; truncated: boolean };
    }
    onProgress?.(list.length, list.length, "");
    return last!;
  },
  /** 양식함 — 목록에서 고른 양식은 File 로 받아, 직접 올린 파일과 똑같이 uploadReference 로 보낸다 */
  listForms: () => request<{ forms: FormCardDTO[] }>("/api/forms").then((r) => r.forms),
  formPreviewUrl: (id: string) => `/api/forms/file?id=${encodeURIComponent(id)}&preview=1`,
  fetchForm: async (card: FormCardDTO): Promise<File> => {
    let res: Response;
    try {
      res = await fetch(`/api/forms/file?id=${encodeURIComponent(card.id)}`);
    } catch (e) {
      throw new ApiError(0, `${card.fileName}: 서버에 연결할 수 없습니다(${errorMessage(e)})`);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, body.error ?? `${card.fileName}: ${res.status} ${res.statusText}`);
    }
    return new File([await res.blob()], card.fileName);
  },
  addForm: async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append("file", file);
    let res: Response;
    try {
      res = await fetch("/api/forms", { method: "POST", body: fd, headers: { Accept: "application/json" } });
    } catch (e) {
      throw new ApiError(0, `${file.name}: 서버에 연결할 수 없습니다(${errorMessage(e)})`);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; id?: string };
    if (!res.ok || !body.id) throw new ApiError(res.status, body.error ?? `${file.name}: ${res.status} ${res.statusText}`);
    return body.id;
  },
  removeForm: (id: string) => request<{ removed: string }>(`/api/forms?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  /**
   * 정산·결과보고 자료(여러 파일) — **한 파일씩** 올린다. 30개·180MB 를 한 요청에 담으면 서버가 전부를
   * 메모리에 올린 채 PDF 텍스트 추출을 몇 분씩 하다 요청 시간 제한에 걸린다(실사용 2026-10-02). 한 장씩이면
   * 중간에 끊겨도 앞의 파일은 남고, 진행률을 보여 줄 수 있다. 변환에 실패한 파일은 errors 로 돌아온다.
   */
  /** box: 올해 자료(materials, 기본) / 전년도 참고자료(prior) */
  uploadMaterials: async (id: string, files: File[], onProgress?: (done: number, total: number, name: string) => void, box: MaterialBoxDTO = "materials") => {
    let materials: MaterialDTO[] = [];
    const errors: { name: string; message: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onProgress?.(i, files.length, f.name);
      const fd = new FormData();
      fd.append("files", f);
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(id)}/materials${boxQuery(box, "?")}`, { method: "POST", body: fd, headers: { Accept: "application/json" } });
        const body = (await res.json().catch(() => ({}))) as { error?: string; materials?: MaterialDTO[]; errors?: { name: string; message: string }[] };
        if (body.materials) materials = body.materials;
        if (body.errors?.length) errors.push(...body.errors);
        else if (!res.ok) errors.push({ name: f.name, message: body.error ?? `${res.status} ${res.statusText}` });
      } catch (e) {
        // 서버가 내려간 경우 — 남은 파일도 모두 실패하므로 여기서 멈춘다
        errors.push({ name: f.name, message: `서버에 연결할 수 없습니다(${errorMessage(e)})` });
        for (const rest of files.slice(i + 1)) errors.push({ name: rest.name, message: "올리지 못함(서버 연결 끊김)" });
        break;
      }
    }
    onProgress?.(files.length, files.length, "");
    return { materials, errors };
  },
  listMaterials: (id: string, box: MaterialBoxDTO = "materials") => request<{ materials: MaterialDTO[] }>(`/api/projects/${encodeURIComponent(id)}/materials${boxQuery(box, "?")}`),
  deleteMaterial: (id: string, name: string, box: MaterialBoxDTO = "materials") =>
    request<{ materials: MaterialDTO[] }>(`/api/projects/${encodeURIComponent(id)}/materials?name=${encodeURIComponent(name)}${boxQuery(box, "&")}`, { method: "DELETE" }),
  /** 프로젝트 설정 바꾸기 — 결과·정산의 사업 구분(수탁|자체), 양식 맞춰 쓰기의 쓰임(고쳐 쓰기|새로 쓰기) */
  updateProject: (id: string, patch: { 사업구분: FundingType } | { 양식쓰임: TemplateMode }) =>
    request<{ project: ProjectDTO }>(`/api/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }).then((r) => r.project),
  deleteProject: (id: string) => request<{ ok: true; id: string }>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // runs
  runStage: (projectId: string, stage: Stage, opts: { resume?: boolean; instruction?: string; model?: string; autoChain?: boolean; supplementalResearch?: boolean; afterScan?: boolean } = {}) =>
    // afterScan 로 글자 인식을 기다리게 되면 runId 없이 { queued: true } 가 온다 — 그 응답을 쓰는 곳은 새 프로젝트 화면뿐이고 결과를 읽지 않는다
    request<{ runId: string; sessionId: string }>(
      `${stageBase(projectId, stage)}/run`,
      json(opts),
    ),
  /** run the reviewer on the given stage's document (stage=review, --json-schema) */
  runReview: (projectId: string, target: Stage) =>
    request<{ runId: string; sessionId: string }>(`/api/projects/${encodeURIComponent(projectId)}/stages/review/run`, json({ reviewTarget: target })),
  getRun: (runId: string) => request<{ run: RunDTO; active: boolean }>(`/api/runs/${encodeURIComponent(runId)}`),
  cancelRun: (runId: string) => request<unknown>(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" }),
  eventsUrl: (runId: string) => `/api/runs/${encodeURIComponent(runId)}/events`,

  // documents
  getDoc: (projectId: string, stage: Stage) => request<{ doc: DocModel | null; version: number }>(`${stageBase(projectId, stage)}/doc`),
  getDsl: (projectId: string, stage: Stage) => request<{ dsl?: string; markdown?: string } | string>(`${stageBase(projectId, stage)}/doc?format=dsl`, { headers: { Accept: "text/plain, application/json" } }),
  getResearch: (projectId: string) => request<{ markdown: string }>(`${stageBase(projectId, "research")}/doc`),
  /** 노트 단계(research·ledger)의 마크다운 — lib/contracts.ts NOTES_STAGE_FILE */
  getNotes: (projectId: string, stage: Stage) => request<{ markdown: string | null }>(`${stageBase(projectId, stage)}/doc`),
  putDoc: (projectId: string, stage: Stage, doc: DocModel) => request<{ version: number }>(`${stageBase(projectId, stage)}/doc`, { method: "PUT", body: JSON.stringify({ doc }) }),

  // export / render / download
  /** 올린 참고 문서 하나를 뺀다 */
  removeReference: (id: string, name: string) =>
    request<{ project: ProjectDTO; removed: string }>(`/api/projects/${encodeURIComponent(id)}/reference?name=${encodeURIComponent(name)}`, { method: "DELETE" }),
  /** 양식 맞춰 쓰기: 바뀐 곳 표·지시와 답 기록·파일 이름 */
  getTemplate: (projectId: string) =>
    request<{ template: string | null; references: string[]; changes: string | null; dialog: { at: string; role: "user" | "assistant"; text: string }[] }>(`/api/projects/${encodeURIComponent(projectId)}/template`),
  exportStage: (projectId: string, stage: Stage) => request<ExportReportDTO>(`${stageBase(projectId, stage)}/export`, { method: "POST" }),
  renderManifest: (projectId: string, stage: Stage) => request<{ pages: number; hash: string }>(`${stageBase(projectId, stage)}/render/manifest`),
  /** page index is 0-based (docs/architecture.md M4: "page 0 SVG") */
  renderPageUrl: (projectId: string, stage: Stage, page: number, hash?: string) => `${stageBase(projectId, stage)}/render?page=${page}${hash ? `&h=${encodeURIComponent(hash)}` : ""}`,
  downloadUrl: (projectId: string, stage: Stage, format: "hwpx" | "pdf" | "md" | "txt") => `${stageBase(projectId, stage)}/download?format=${format}`,

  // history
  history: (projectId: string, stage: Stage) => request<{ versions: VersionDTO[] }>(`${stageBase(projectId, stage)}/history`),
  restore: (projectId: string, stage: Stage, seq: number) => request<unknown>(`${stageBase(projectId, stage)}/history/restore`, json({ seq })),
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.status ? `${e.message} (HTTP ${e.status})` : e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
