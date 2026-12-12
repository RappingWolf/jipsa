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
export function memoColorDots(color, choose, dot = "memo-dot") {
  return noteColors.map((c) => {
    const pick = button(
      "",
      () => {
        for (const other of pick.parentElement.querySelectorAll("[data-color]"))
          other.setAttribute("aria-pressed", String(other === pick));
        return choose(c);
      },
      dot,
    );
    pick.dataset.color = c;
    pick.setAttribute("aria-label", t(noteColorNames[c]));
    pick.setAttribute("aria-pressed", String(c === color));
    return pick;
  });
}
export function memoTools(row, paper, color, paint, end, dot) {
  row.onclick = (event) => event.stopPropagation();
  row.onmousedown = (event) => event.preventDefault();
  row.append(
    ...memoColorDots(
      color,
      (c) => {
        paper.dataset.color = c;
        return paint(c);
      },
      dot,
    ),
    end,
  );
  for (const tool of row.children) tool.tabIndex = -1;
  return row;
}
