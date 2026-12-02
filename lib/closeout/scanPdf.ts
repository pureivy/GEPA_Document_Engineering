/**
 * 스캔 PDF(글자 층이 없는 그림 PDF)를 에이전트가 읽을 수 있게 — 쪽 그림 + 한국어 OCR 글.
 *
 * 지급 공문 붙임(신청서·결과물·영수증), 용역 완료보고서는 대개 종이를 스캔한 PDF라 pdftotext 가 빈 글을 낸다.
 * 에이전트의 Read 는 PDF 를 그림으로 바꾸는 pdftoppm 이 있어야 읽는데 이 PC 에는 없어서, 향토뿌리 성과 분석이
 * 48개(804쪽)를 하나도 열지 못했다 — 우수사례 전후 수치·만족도가 빈 원인(담당자 2026-10-21).
 *   - 쪽 그림: PyMuPDF 로 `materials/pages/<자료이름>/p001.jpg` (회색조 150dpi JPEG)
 *   - 글: Windows 내장 OCR(한국어)로 읽어 `materials/text/<자료이름>.md` — 숫자·고유명사가 틀릴 수 있어 쪽 그림 경로를 함께 적는다
 * 한 쪽에 1초 남짓이라 프로젝트 하나에 십여 분 걸린다. 올릴 때는 뒤에서 돌리고(startScanPending),
 * 정산자료·성과 분석 단계는 시작 전에 끝나기를 기다린다(awaitScans, runIntegration.prepareStage).
 * PyMuPDF·한국어 OCR 이 없으면(다른 OS 등) 아무것도 하지 않는다 — 예전처럼 원본 직접 읽기 안내가 남는다.
 */
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeSync } from "../fsSafe";
import { materialsDir, writeMaterialsIndex } from "./materials";

/** 쪽이 아주 많은 PDF(지급 공문 붙임 121쪽 등)도 받되, 끝없이 돌지 않게 */
const MAX_PAGES = 150;
const DPI = 150;

const RENDER_PY = String.raw`import sys, fitz
src, out, dpi, maxp = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
doc = fitz.open(src)
for i in range(min(doc.page_count, maxp)):
    pix = doc[i].get_pixmap(dpi=dpi, colorspace=fitz.csGRAY)
    pix.save("%s/p%03d.jpg" % (out, i + 1), jpg_quality=70)
print(doc.page_count)
`;

/**
 * 스캔 쪽에서 사진만 잘라 낸다 — 기업이 낸 결과보고서의 「사업 수행 과정(사진)」 쪽에 설비 설치·포장재·시제품 사진이 있는데
 * 쪽 통째 그림이라 결과보고서 사진 대지에 쓸 수 없었다(2026-12-02 향토뿌리: 역량 강화 4개 사업 절에 사진이 하나도 없음).
 * PyMuPDF 만 쓴다(배포 PC 에 numpy·PIL 이 없을 수 있다): 40dpi 회색조로 그려 「흰 바탕이 아닌 화소가 촘촘한 곳」을 찾고,
 * 흰 틈에서 붙은 사진을 가른 뒤 25×20mm 이상·가로세로 2.5배 이하·쪽의 60% 이하만 원래 색 150dpi 로 잘라 저장한다.
 * 글줄·표 선·도장은 촘촘하지 않거나 작아 빠진다. 출력: 잘라 낸 장수.
 */
const PHOTOS_PY = String.raw`import sys, os, fitz
src, out, maxp = sys.argv[1], sys.argv[2], int(sys.argv[3])
DPI = 40
MM = 25.4 / DPI
def boxes_of(page):
    pix = page.get_pixmap(dpi=DPI, colorspace=fitz.csGRAY)
    w, h, s = pix.width, pix.height, pix.samples
    ink = [1 if v < 225 else 0 for v in s]
    I = [[0] * (w + 1) for _ in range(h + 1)]
    for y in range(h):
        row = 0; Iy = I[y + 1]; Ip = I[y]; b = y * w
        for x in range(w):
            row += ink[b + x]; Iy[x + 1] = Ip[x + 1] + row
    R = 6
    m = bytearray(w * h)
    for y in range(h):
        y0, y1 = max(0, y - R), min(h, y + R + 1)
        for x in range(w):
            x0, x1 = max(0, x - R), min(w, x + R + 1)
            if I[y1][x1] - I[y0][x1] - I[y1][x0] + I[y0][x0] >= 0.6 * (y1 - y0) * (x1 - x0): m[y * w + x] = 1
    seen = bytearray(w * h); found = []
    for i in range(w * h):
        if not m[i] or seen[i]: continue
        st = [i]; seen[i] = 1; x0 = x1 = i % w; y0 = y1 = i // w; cnt = 0
        while st:
            j = st.pop(); cnt += 1; x, y = j % w, j // w
            x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y)
            for k in ((j - 1) if x > 0 else -1, (j + 1) if x < w - 1 else -1, j - w, j + w):
                if 0 <= k < w * h and m[k] and not seen[k]: seen[k] = 1; st.append(k)
        if cnt >= 0.5 * (x1 - x0 + 1) * (y1 - y0 + 1): found.append((x0, y0, x1 + 1, y1 + 1))
    def dens(x0, y0, x1, y1): return (I[y1][x1] - I[y0][x1] - I[y1][x0] + I[y0][x0]) / max(1, (x1 - x0) * (y1 - y0))
    def split(b, depth=0):
        x0, y0, x1, y1 = b
        if depth < 4:
            for axis in (0, 1):
                lo, hi = (y0, y1) if axis == 0 else (x0, x1)
                gaps = [k for k in range(lo + 8, hi - 8) if (dens(x0, k, x1, k + 1) if axis == 0 else dens(k, y0, k + 1, y1)) < 0.2]
                if gaps:
                    k = gaps[len(gaps) // 2]
                    a, c = ((x0, y0, x1, k), (x0, k + 1, x1, y1)) if axis == 0 else ((x0, y0, k, y1), (k + 1, y0, x1, y1))
                    return split(a, depth + 1) + split(c, depth + 1)
        return [b]
    res = []
    for b in found:
        for (x0, y0, x1, y1) in split(b):
            bw, bh = (x1 - x0) * MM, (y1 - y0) * MM
            if bw < 25 or bh < 20 or max(bw, bh) / min(bw, bh) > 2.5: continue
            if (x1 - x0) * (y1 - y0) > 0.6 * w * h: continue
            if dens(x0, y0, x1, y1) < 0.7: continue
            res.append(fitz.Rect(x0 * 72 / DPI, y0 * 72 / DPI, x1 * 72 / DPI, y1 * 72 / DPI))
    return sorted(res, key=lambda r: (round(r.y0 / 20), r.x0))
os.makedirs(out, exist_ok=True)
doc = fitz.open(src); n = 0
for i in range(min(doc.page_count, maxp)):
    for k, r in enumerate(boxes_of(doc[i])):
        doc[i].get_pixmap(dpi=150, clip=r).save("%s/p%03d_%d.jpg" % (out, i + 1, k + 1), jpg_quality=80); n += 1
print(n)
`;

// PowerShell 5.1 은 BOM 없는 UTF-8 스크립트를 ANSI 로 읽는다 — 스크립트에는 ASCII 만 둔다
const OCR_PS1 = String.raw`param([string]$dir, [string]$outFile)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language("ko")))
if ($null -eq $engine) { throw "no korean ocr" }
$sb = New-Object System.Text.StringBuilder
foreach ($f in (Get-ChildItem $dir -Filter *.jpg | Sort-Object Name)) {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.FullName)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    [void]$sb.AppendLine("=== " + $f.BaseName)
    foreach ($l in $res.Lines) { [void]$sb.AppendLine($l.Text) }
  } finally { $stream.Dispose() }
}
[IO.File]::WriteAllText($outFile, $sb.ToString(), [Text.Encoding]::UTF8)
`;

function pythonBin(): string {
  return process.env.GEPA_PYTHON?.trim() || "python";
}

let available: boolean | undefined;
/** PyMuPDF 와 Windows 한국어 OCR 이 있는가 — 한 번만 본다. GEPA_NO_OCR=1 이면 끈다 */
export function scanAvailable(): boolean {
  if (available !== undefined) return available;
  if (process.platform !== "win32" || process.env.GEPA_NO_OCR === "1") return (available = false);
  try {
    execFileSync(pythonBin(), ["-E", "-c", "import fitz"], { stdio: "ignore", windowsHide: true, timeout: 30_000 });
    available = true;
  } catch {
    available = false;
  }
  return available;
}

function run(bin: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error(String(stderr || err.message).trim().slice(0, 300))) : resolve(String(stdout)),
    ),
  );
}

export function pagesDirOf(dir: string, name: string): string {
  return join(dir, "pages", name.replace(/\.pdf$/i, ""));
}

/** 스캔 쪽에서 잘라 낸 사진 폴더 — `materials/pages/<자료이름>/photos/pNNN_k.jpg` (쪽 그림과 함께 지워진다) */
export function photosDirOf(pagesDir: string): string {
  return join(pagesDir, "photos");
}

/** 스캔 PDF 의 쪽마다 사진을 잘라 낸다(PHOTOS_PY). 잘라 낸 장수 — 사진이 없어도 폴더를 남겨 다시 하지 않는다 */
export async function cropScanPhotos(src: string, pagesDir: string, maxPages = MAX_PAGES): Promise<number> {
  const work = mkdtempSync(join(tmpdir(), "gepa-photo-"));
  const out = photosDirOf(pagesDir);
  try {
    removeSync(out);
    mkdirSync(out, { recursive: true });
    const py = join(work, "photos.py");
    writeFileSync(py, PHOTOS_PY, "utf8");
    return Number((await run(pythonBin(), ["-E", "-P", py, src, out, String(maxPages)], 20 * 60_000)).trim()) || 0;
  } finally {
    removeSync(work);
  }
}

/** 글자 인식은 했는데 사진을 아직 잘라 내지 않은 스캔 PDF — 사진 기능 전에 올린 자료 */
export function pendingPhotoCrops(projectId: string): string[] {
  const dir = materialsDir(projectId);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /\.pdf$/i.test(n) && existsSync(pagesDirOf(dir, n)) && !existsSync(photosDirOf(pagesDirOf(dir, n))));
}

/** 글자 층이 없어 원본 직접 읽기로 남은 PDF(아직 OCR 하지 않은 것) */
export function pendingScans(projectId: string): string[] {
  const dir = materialsDir(projectId);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /\.pdf$/i.test(n) && !existsSync(join(dir, "text", `${n}.md`)) && !existsSync(join(dir, "text", `${n}.scanfail`)));
}

/** 글자 인식이 아직 남았는가(단계 실행 전에 본다). 도구가 없는 PC 에서는 늘 0 */
export function scanBacklog(projectId: string): { pending: number; running: boolean } {
  if (!scanAvailable()) return { pending: 0, running: false };
  return { pending: pendingScans(projectId).length + pendingPhotoCrops(projectId).length, running: running.has(projectId) };
}

/** OCR 결과를 에이전트가 읽을 글로 — 쪽마다 그림 경로를 달아 숫자를 그림으로 확인하게 한다(rel: 프로젝트 폴더에서 본 쪽 그림 폴더) */
export function ocrMarkdown(name: string, ocr: string, pageCount: number, rendered: number, rel = `materials/pages/${name.replace(/\.pdf$/i, "")}`): string {
  const pages = ocr.split(/^=== (p\d{3})\s*$/m);
  const out = [
    `# 자료 — ${name} (스캔 PDF, 글자 인식)`,
    "",
    `> 종이를 스캔한 PDF라 Windows 글자 인식(OCR)으로 옮겼다(${pageCount}쪽${rendered < pageCount ? `, 앞 ${rendered}쪽만` : ""}). 금액·날짜·상호는 틀릴 수 있다 —`,
    `> 보고서에 옮길 수치는 그 쪽 그림(\`${rel}/pNNN.jpg\`)을 Read 로 열어 확인한다. 도장·손글씨 자리의 깨진 글자는 무시한다.`,
    "",
  ];
  for (let i = 1; i < pages.length; i += 2) {
    const body = pages[i + 1].trim();
    out.push(`## ${Number(pages[i].slice(1))}쪽 — \`${rel}/${pages[i]}.jpg\``, "", body || "(글자 없음 — 사진·도장 쪽)", "");
  }
  return out.join("\n");
}

/**
 * PDF 하나를 쪽 그림(pagesDir/pNNN.jpg)으로 그리고 한국어 OCR 로 읽는다 — 자료함(scanPdf)과 참고자료 올리기(reference 라우트)가 같이 쓴다.
 * 그린 쪽이 없으면 undefined. 도구가 없으면 부르는 쪽이 scanAvailable() 로 먼저 거른다.
 */
export async function ocrPdfFile(src: string, pagesDir: string, maxPages = MAX_PAGES): Promise<{ ocr: string; pageCount: number; rendered: number } | undefined> {
  const work = mkdtempSync(join(tmpdir(), "gepa-ocr-"));
  try {
    removeSync(pagesDir);
    mkdirSync(pagesDir, { recursive: true });
    const py = join(work, "render.py");
    const ps1 = join(work, "ocr.ps1");
    writeFileSync(py, RENDER_PY, "utf8");
    writeFileSync(ps1, OCR_PS1, "utf8");
    // -E -P: 환경 변수·스크립트 폴더의 모듈을 끌어오지 않는다(PyMuPDF 는 사용자 site-packages 에 있어 -I 는 못 쓴다)
    const pageCount = Number((await run(pythonBin(), ["-E", "-P", py, src, pagesDir, String(DPI), String(maxPages)], 10 * 60_000)).trim()) || 0;
    const rendered = readdirSync(pagesDir).filter((f) => f.endsWith(".jpg")).length;
    if (!rendered) return undefined;
    const outFile = join(work, "ocr.txt");
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps1, pagesDir, outFile], Math.max(5 * 60_000, rendered * 15_000));
    return { ocr: readFileSync(outFile, "utf8").replace(/^﻿/, ""), pageCount: pageCount || rendered, rendered };
  } finally {
    removeSync(work);
  }
}

/** PDF 하나: 쪽 그림 → OCR → text/<이름>.md. 실패하면 false(원본 직접 읽기 안내가 그대로 남는다) */
export async function scanPdf(projectId: string, name: string): Promise<boolean> {
  const dir = materialsDir(projectId);
  const pagesDir = pagesDirOf(dir, name);
  try {
    const r = await ocrPdfFile(join(dir, name), pagesDir);
    if (!r) return false;
    writeFileSync(join(dir, "text", `${name}.md`), ocrMarkdown(name, r.ocr, r.pageCount, r.rendered), "utf8");
    writeFileSync(join(dir, "text", `${name}.note`), "스캔 PDF — 글자 인식(OCR) 결과, 수치는 쪽 그림으로 확인", "utf8");
    await cropScanPhotos(join(dir, name), pagesDir).catch((e: Error) => console.error(`[scanPdf] ${name} 사진 자르기: ${e.message}`));
    return true;
  } catch (e) {
    console.error(`[scanPdf] ${name}: ${(e as Error).message}`);
    removeSync(pagesDir);
    // 다시 올리면(saveMaterial) 지워져 한 번 더 시도한다 — 그 전에는 단계마다 같은 실패를 되풀이하지 않는다
    writeFileSync(join(dir, "text", `${name}.scanfail`), (e as Error).message, "utf8");
    return false;
  }
}

// 프로젝트마다 하나씩만 돌린다 — 올리는 중에 또 올리면 앞의 작업 뒤에 잇는다.
// Next 는 라우트마다 모듈을 따로 묶을 수 있어(업로드 라우트·실행 라우트) 표를 globalThis 에 둬 한 프로세스에서 같이 쓴다
const running: Map<string, Promise<number>> = ((globalThis as { __gepaScanRunning?: Map<string, Promise<number>> }).__gepaScanRunning ??= new Map());

/** 남은 스캔 PDF 를 뒤에서 처리한다(이미 돌고 있으면 그 작업을 돌려준다) */
export function startScanPending(projectId: string): Promise<number> {
  if (!scanAvailable()) return Promise.resolve(0);
  const prev = running.get(projectId);
  const job = (prev ?? Promise.resolve(0)).then(async () => {
    let done = 0;
    // 처리 중에 새로 올린 PDF 도 잡도록 매번 다시 본다
    for (let names = pendingScans(projectId), tried = new Set<string>(); names.some((n) => !tried.has(n)); names = pendingScans(projectId)) {
      for (const n of names) {
        if (tried.has(n)) continue;
        tried.add(n);
        if (await scanPdf(projectId, n)) done++;
      }
      writeMaterialsIndex(projectId);
    }
    // 사진 기능 전에 글자 인식만 해 둔 자료 — 사진만 잘라 낸다
    const crops = pendingPhotoCrops(projectId);
    for (const n of crops) {
      const dir = materialsDir(projectId);
      await cropScanPhotos(join(dir, n), pagesDirOf(dir, n)).catch((e: Error) => console.error(`[scanPdf] ${n} 사진 자르기: ${e.message}`));
    }
    if (crops.length) writeMaterialsIndex(projectId);
    return done;
  });
  const tracked = job.finally(() => {
    if (running.get(projectId) === tracked) running.delete(projectId);
  });
  running.set(projectId, tracked);
  return tracked;
}

/** 단계 시작 전: 남은 스캔 PDF 를 처리하고 끝나기를 기다린다 */
export function awaitScans(projectId: string): Promise<number> {
  return pendingScans(projectId).length || pendingPhotoCrops(projectId).length || running.has(projectId) ? startScanPending(projectId) : Promise.resolve(0);
}
