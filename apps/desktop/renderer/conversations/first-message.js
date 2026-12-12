import { $, error, listing, rpc } from "../common.js";
import { refreshHandoffPrompt, sessionHandoff } from "../handoff.js";
import { t } from "../i18n.js";
import { applySessionDefaults } from "../workspace.js";
import { workStatusText } from "../works/index.js";
export let promptRequest = 0;
export let firstPromptEdited = false;
let promptWork = "";
$("work-prompt").oninput = () => {
  firstPromptEdited = true;
  $("copy-prompt").textContent = t("첫 메시지 복사");
  if (sessionHandoff) {
    sessionHandoff.preview = $("work-prompt").value;
    $("handoff-reviewed").checked = false;
    $("start").disabled = true;
  }
};
export function chooseSessionWork(id) {
  const select = $("session-work");
  select.replaceChildren(new Option(t("업무 없이 시작"), ""));
  for (const work of listing.works || [])
    select.add(
      new Option(
        work.title +
          (work.status === "done" ? " · " + workStatusText(work.status) : ""),
        work.id,
      ),
    );
  select.value = id;
  updateWorkPrompt();
}
export function showWorkGuide(guide) {
  $("work-guide").textContent = guide || "";
  $("work-guide-box").hidden = !guide;
}
export function nextPromptRequest() {
  firstPromptEdited = false;
  return ++promptRequest;
}
async function updateWorkPrompt() {
  if (sessionHandoff) return refreshHandoffPrompt();
  const request = nextPromptRequest();
  const id = $("session-work").value;
  promptWork = id;
  $("work-prompt").disabled = !!id;
  $("work-prompt").value = "";
  showWorkGuide("");
  $("copy-prompt").textContent = t("첫 메시지 복사");
  $("prompt-label").hidden = $("copy-prompt").hidden = !id;
  $("start").disabled = !!id;
  $("copy-prompt").disabled = !!id;
  if (!id) return;
  try {
    const result = await rpc("work_prompt", {
      work_id: id,
    });
    if (request !== promptRequest) return;
    $("work-prompt").value = result.prompt;
    showWorkGuide(result.guide);
    $("work-prompt").disabled = false;
    $("copy-prompt").disabled = false;
    $("start").disabled = false;
  } catch (e) {
    error(e);
  }
}
$("session-work").onchange = () => {
  if (
    firstPromptEdited &&
    !confirm(t("수정한 첫 메시지를 새 업무 안내로 바꿀까요?"))
  ) {
    $("session-work").value = promptWork;
    return;
  }
  applySessionDefaults($("session-work").value);
  updateWorkPrompt();
};
$("copy-prompt").onclick = async () => {
  try {
    await navigator.clipboard.writeText(
      [$("work-prompt").value, $("work-guide").textContent]
        .filter(Boolean)
        .join("\n\n"),
    );
    $("copy-prompt").textContent = t("복사됨");
  } catch (e) {
    error(e);
  }
};
