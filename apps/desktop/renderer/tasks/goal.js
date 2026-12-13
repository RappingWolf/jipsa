import { $, button, element, rememberOpen, rpc } from "../common.js";
import {
  activeDocumentWork,
  documentVersions,
  readWorkDocument,
} from "../documents/index.js";
import { renderDocumentMarkdown } from "../documents/markdown.js";
import { documentState, latestDocuments } from "../documents/status.js";
import { t, uiLanguage } from "../i18n.js";
import { openMacros } from "../macros/index.js";
import { navigationBusy } from "../navigation.js";
import { documentRetired } from "../packages/documents/shared.js";
import { drawTaskBoardCount, taskBoardWork } from "./index.js";
const openGoals = new Set();
function taskGoalText(content) {
  const lines = content
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(0, 12);
  return [
    lines.find((line) => /^#{1,6}\s/.test(line)),
    lines.find((line) => !/^(#{1,6}\s|`{3,}|~{3,}|\s*\|)/.test(line)),
  ]
    .filter(Boolean)
    .map((line) => renderDocumentMarkdown(line).textContent.trim())
    .join(" — ");
}
export function drawTaskGoal() {
  drawTaskBoardCount();
  const host = $("task-goal"),
    workId = activeDocumentWork();
  if (!host || !workId || workId !== taskBoardWork || navigationBusy()) return;
  const latest = latestDocuments(
    documentVersions.filter(
      (doc) => doc.work_id === workId && doc.kind === "goal",
    ),
  ).sort((a, b) => b.created - a.created)[0];
  const basis =
    latest && !documentRetired(documentState(latest, documentVersions).status)
      ? latest
      : null;
  const signature = JSON.stringify([workId, latest, uiLanguage]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.replaceChildren();
  const line = $("task-goal-line");
  line.replaceChildren(element("strong", t("목표")), " ");
  if (basis) line.append(basis.name + " · v" + basis.version);
  else
    line.append(
      element(
        "span",
        t(
          latest
            ? "목표 없음 · 목표 문서를 내렸습니다."
            : "아직 목표 문서가 없습니다. 'Task로 나누기'를 쓰면 AI가 함께 만듭니다.",
        ),
        "muted",
      ),
    );
  const goal = element("details", undefined, "overview-section");
  goal.dataset.section = "goal";
  rememberOpen(goal, openGoals, workId);
  goal.append(element("summary", t("목표 문서") + " ↗"));
  host.append(goal);
  if (basis) {
    goal.append(
      button(
        basis.name + " · v" + basis.version,
        () => readWorkDocument(workId, basis.document_id, basis.version),
        "overview-link",
      ),
    );
    const preview = element("p", t("불러오는 중"), "goal-preview");
    goal.append(preview);
    rpc("document_read", {
      work_id: workId,
      kind: basis.document_id,
      version: basis.version,
    })
      .then((result) => {
        if (!preview.isConnected || activeDocumentWork() !== workId) return;
        preview.textContent = result.document.content;
        line.replaceChildren(
          element("strong", t("목표")),
          " " + taskGoalText(result.document.content),
        );
      })
      .catch((e) => {
        preview.textContent = String(e.message || e);
      });
  }
  goal.append(button(t("Task로 나누기"), () => openMacros("slice")));
}
