import { button, rpc } from "../common.js";
import { t } from "../i18n.js";
import { noteColorNames, noteColors } from "../packages/contracts/shared.js";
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
export function memoTools(row, paper, color, paint, end, dot) {
  row.onclick = (event) => event.stopPropagation();
  row.onmousedown = (event) => event.preventDefault();
  row.append(
    ...noteColors.map((c) => {
      const pick = button(
        "",
        () => {
          paper.dataset.color = c;
          for (const other of row.querySelectorAll("[data-color]"))
            other.setAttribute("aria-pressed", String(other === pick));
          return paint(c);
        },
        dot,
      );
      pick.dataset.color = c;
      pick.setAttribute("aria-label", t(noteColorNames[c]));
      pick.setAttribute("aria-pressed", String(c === color));
      return pick;
    }),
    end,
  );
  for (const tool of row.children) tool.tabIndex = -1;
  return row;
}
