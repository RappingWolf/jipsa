import { rpc } from "../common.js";
import { t } from "../i18n.js";
export async function memoSave(note, patch) {
  return (
    await rpc("memo_save", {
      id: note.id,
      version: note.version,
      content: note.content,
      ...patch,
    })
  ).note;
}
export function memoDeleteAsked() {
  return confirm(
    t("이 메모를 지울까요? 붙인 그림도 함께 지워지고 되돌릴 수 없습니다."),
  );
}
