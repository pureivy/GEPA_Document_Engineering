"use client";
/**
 * 양식함에서 고르기 — 새 프로젝트의 「양식 맞춰 쓰기」에서 쓴다. 사람마다 쓰는 양식이 달라, 이 사람이 최근에 쓴 양식을
 * 맨 위에 두고 나머지는 분류·검색으로 찾는다. 고르면 파일을 받아 직접 올린 것과 똑같이 첫 파일(양식) 자리에 놓는다.
 */
import { useEffect, useMemo, useState } from "react";
import { Check, FileText, LibraryBig, Trash2 } from "lucide-react";
import type { FormCardDTO } from "@/lib/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/client/format";
import { useRecentForms } from "@/lib/client/prefs";
import { filterForms, RECENT_TAB } from "@/lib/forms/filter";
import { Input } from "@/components/ui/input";

interface Props {
  /** 지금 양식 자리(첫 파일)에 있는 파일 */
  current: File | null;
  /** 그 파일이 양식함에서 온 것이면 id */
  pickedId: string | null;
  onPick: (id: string, file: File) => void;
  onAdded: (id: string, file: File) => void;
}

function Thumb({ form }: { form: FormCardDTO }) {
  const [failed, setFailed] = useState(false);
  if (failed || form.error)
    return (
      <span className="flex h-28 w-20 shrink-0 items-center justify-center border border-slate-200 bg-slate-50 text-slate-300">
        <FileText className="h-5 w-5" />
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- svg 라 최적화할 것이 없다
    <img src={api.formPreviewUrl(form.id)} alt="" loading="lazy" onError={() => setFailed(true)} className="h-28 w-20 shrink-0 border border-slate-200 bg-white object-contain object-top" />
  );
}

export function FormPicker({ current, pickedId, onPick, onAdded }: Props) {
  const recent = useRecentForms();
  const [forms, setForms] = useState<FormCardDTO[] | null>(null);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);

  const load = () =>
    api
      .listForms()
      .then(setForms)
      .catch((e) => {
        setForms((cur) => cur ?? []);
        setNote({ text: errorMessage(e), error: true });
      });
  useEffect(() => {
    void load();
  }, []);

  const categories = useMemo(() => [...new Set((forms ?? []).map((f) => f.category))], [forms]);
  const shown = useMemo(() => filterForms(forms ?? [], { category, query, recent }), [forms, category, query, recent]);
  const hasRecent = (forms ?? []).some((f) => recent.includes(f.id));

  const act = async (key: string, work: () => Promise<string | null>) => {
    setBusy(key);
    setNote(null);
    try {
      const text = await work();
      if (text) setNote({ text, error: false });
    } catch (e) {
      setNote({ text: errorMessage(e), error: true });
    } finally {
      setBusy("");
    }
  };
  const pick = (f: FormCardDTO) =>
    act(f.id, async () => {
      onPick(f.id, await api.fetchForm(f));
      return null;
    });
  const remove = (f: FormCardDTO) => {
    if (!window.confirm(`「${f.name}」을 양식함에서 뺄까요? 같은 양식함을 쓰는 다른 사람의 목록에서도 사라집니다(파일은 양식함의 .trash 폴더에 남습니다).`)) return;
    void act(f.id, async () => {
      await api.removeForm(f.id);
      await load();
      return `「${f.name}」을 양식함에서 뺐습니다`;
    });
  };
  const canAdd = !!current && !pickedId && /\.(hwpx|hwp)$/i.test(current.name);
  const add = () =>
    act("add", async () => {
      const id = await api.addForm(current!);
      onAdded(id, current!);
      await load();
      return `양식함의 「${id.split("/")[0]}」에 넣었습니다 — 다음부터는 목록에서 고르면 됩니다`;
    });

  return (
    <div className="grid gap-2" data-testid="form-picker">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
          <LibraryBig className="h-3.5 w-3.5" />
          양식함에서 고르기
        </span>
        {["", ...(hasRecent ? [RECENT_TAB] : []), ...categories].map((c) => (
          <button
            key={c || "all"}
            type="button"
            aria-pressed={category === c}
            className={cn("rounded border px-2 py-0.5 text-[11px]", category === c ? "border-sky-500 bg-sky-50 text-sky-900" : "border-slate-300 text-slate-600 hover:bg-slate-50")}
            onClick={() => setCategory(c)}
          >
            {c || "전체"}
          </button>
        ))}
      </div>
      <Input id="formQuery" name="formQuery" aria-label="양식 찾기" placeholder="양식 찾기 — 이름이나 장·절 제목" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      {forms === null ? (
        <p className="text-[11px] text-slate-500">양식함을 읽는 중… 새로 넣은 양식이 많으면 처음 한 번은 시간이 걸립니다</p>
      ) : !shown.length ? (
        <p className="text-[11px] text-slate-500">{forms.length ? "찾는 양식이 없습니다. 가진 한글 파일을 아래에서 올려도 됩니다." : "양식함이 비어 있습니다. 아래에서 한글 양식을 올린 뒤 ‘양식함에 넣기’를 누르세요."}</p>
      ) : (
        <ul className="grid max-h-80 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {shown.map((f) => (
            <li key={f.id} className="relative">
              <button
                type="button"
                disabled={!!busy || !!f.error}
                aria-pressed={pickedId === f.id}
                onClick={() => void pick(f)}
                className={cn(
                  "flex h-full w-full gap-2 rounded border p-2 pr-7 text-left text-xs disabled:opacity-60",
                  pickedId === f.id ? "border-sky-500 bg-sky-50" : "border-slate-200 hover:bg-slate-50",
                )}
              >
                <Thumb form={f} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-semibold text-slate-800" title={f.fileName}>
                    {pickedId === f.id ? <Check className="mr-0.5 inline h-3 w-3 text-sky-700" /> : null}
                    {f.name}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    {f.category}
                    {f.pages ? ` · ${f.pages}쪽` : ""}
                    {busy === f.id ? " · 가져오는 중…" : ""}
                  </span>
                  <span className={cn("line-clamp-2 text-[10px]", f.error ? "text-red-600" : "text-slate-400")} title={f.outline.join("\n")}>
                    {f.error ? `읽지 못했습니다: ${f.error}` : f.outline.join(" / ")}
                  </span>
                </span>
              </button>
              <button type="button" aria-label={`${f.name} 양식함에서 빼기`} disabled={!!busy} className="absolute right-1 top-1 rounded p-1 text-slate-300 hover:text-red-600" onClick={() => remove(f)}>
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {canAdd ? (
        <p className="text-[11px] text-slate-600">
          「{current!.name}」을 다음에도 쓰려면{" "}
          <button type="button" className="text-sky-700 underline disabled:opacity-60" disabled={!!busy} onClick={() => void add()}>
            {busy === "add" ? "넣는 중…" : "양식함에 넣기"}
          </button>
        </p>
      ) : null}
      {note ? <p className={cn("text-[11px]", note.error ? "text-red-600" : "text-sky-700")}>{note.text}</p> : null}
    </div>
  );
}
