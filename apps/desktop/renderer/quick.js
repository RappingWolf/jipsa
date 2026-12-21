import { $, element } from "./common.js";
import { t } from "./i18n.js";

const key = "jipsa.quick.off",
  rows = [
    ["open-glance", "주간 보고"],
    ["open-daily", "당일 보고"],
    ["in-progress", "진행 중"],
    ["my-decisions", "결재판"],
    ["backlog", "백로그"],
    ["due-soon", "리마인더(카드)"],
    ["reminders", "리마인더(메모)"],
    ["open-prs", "PR 현황"],
    ["deploys", "배포"],
    ["recent-sessions", "최근 작업한 대화"],
  ],
  off = () => (localStorage.getItem(key) || "").split(",").filter(Boolean);
function apply() {
  for (const [id] of rows)
    $(id).toggleAttribute("data-off", off().includes(id));
}
$("quick-options").append(
  ...rows.map(([id, name]) => {
    const label = element("label"),
      box = element("input");
    box.type = "checkbox";
    box.value = id;
    box.checked = !off().includes(id);
    box.onchange = () => {
      localStorage.setItem(
        key,
        off()
          .filter((row) => row !== id)
          .concat(box.checked ? [] : [id])
          .join(","),
      );
      apply();
    };
    label.append(box, t(name));
    return label;
  }),
);
$("quick-choose").onclick = () => {
  $("quick-options").hidden = !$("quick-options").hidden;
  $("quick-choose").setAttribute(
    "aria-expanded",
    String(!$("quick-options").hidden),
  );
};
apply();
