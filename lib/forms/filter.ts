/** 양식함 목록 거르기 — 화면(components/pipeline/FormPicker.tsx)이 쓴다. 서버 코드를 부르지 않는다 */
import type { FormCardDTO } from "../contracts";

export const RECENT_TAB = "최근 쓴 양식";

/** 띄어쓰기·괄호 표기가 사람마다 달라 글자와 숫자만 견준다 */
const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function filterForms(forms: FormCardDTO[], o: { category: string; query: string; recent: string[] }): FormCardDTO[] {
  const words = o.query.split(/\s+/).map(norm).filter(Boolean);
  const rank = (f: FormCardDTO) => {
    const i = o.recent.indexOf(f.id);
    return i < 0 ? o.recent.length : i;
  };
  return forms
    .filter((f) => (o.category === RECENT_TAB ? o.recent.includes(f.id) : !o.category || f.category === o.category))
    .filter((f) => {
      const hay = norm([f.name, f.category, ...f.outline].join(" "));
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => rank(a) - rank(b));
}
