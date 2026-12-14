import {
  $,
  button,
  dragStarted,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
  selected,
} from "../common.js";
import { agentName, workTitle } from "../conversations/names.js";
import { documentWindow } from "../document-window.js";
import { dock } from "../dock.js";
import { agents } from "../packages/agents/shared.js";
import {
  macroDescriptionMaxLength,
  macroAliasMaxLength,
  macroNameMaxLength,
  promptMaxLength,
} from "../packages/contracts/shared.js";
import { activeDocumentWork, documentView } from "../documents/index.js";
import { languageText } from "../i18n.js";
import {
  navigationDragEnd,
  navigationDragStart,
  navigationOrder,
  navigationSaveOrder,
} from "../navigation.js";
import {
  launch,
  selectSession,
  terminal,
  terminalReady,
  terminalSessions,
} from "../terminal/index.js";
import { chooseWork, selectedWork } from "../works/index.js";
import { current, latestSession } from "../workspace.js";
import { shortTime } from "../time.js";
export let macroItems = [];
export let macroPreferences = {};
export function readMacroPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem("jipsa.macros") || "{}");
    macroPreferences =
      saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch {
    macroPreferences = {};
  }
}
readMacroPreferences();
let macroPadExpanded = localStorage.getItem("jipsa.macros.expanded") === "1";
let macroFolded = localStorage.getItem("jipsa.macros.folded") === "1";
export function macroPreference(id) {
  const value = macroPreferences[id];
  return value && typeof value === "object" ? value : {};
}
function macroLabel(macro) {
  const alias = macroPreference(macro.id).alias;
  return typeof alias === "string" && alias.trim() ? alias.trim() : macro.title;
}
export function macroDescription(macro) {
  const description = macroPreference(macro.id).description;
  return typeof description === "string" && description.trim()
    ? description.trim()
    : macro.description;
}
export function saveMacroPreference(id, patch) {
  macroPreferences[id] = { ...macroPreference(id), ...patch };
  localStorage.setItem("jipsa.macros", JSON.stringify(macroPreferences));
  drawMacroKeyboard();
}
let macrosLoaded = false;
/** @type {Promise<unknown> | null} */
let pendingMacroList = null;
export async function loadMacroItems(reload = false) {
  if (!reload && macrosLoaded) return macroItems;
  const request = rpc("macro_list");
  pendingMacroList = request;
  try {
    const { macros } = await request;
    if (pendingMacroList === request) {
      macroItems = macros;
      macrosLoaded = true;
    }
    return macroItems;
  } finally {
    if (pendingMacroList === request) pendingMacroList = null;
  }
}
export async function refreshMacros() {
  if (pendingMacroList) return;
  if (!macrosLoaded) {
    await loadMacroItems();
    drawMacroKeyboard();
    return;
  }
  const before = new Set(macroItems.map((macro) => macro.id)),
    drawn = JSON.stringify(macroItems);
  await loadMacroItems(true);
  if (JSON.stringify(macroItems) === drawn) return;
  for (const macro of macroItems)
    if (!before.has(macro.id) && !macroPreferences[macro.id])
      saveMacroPreference(macro.id, { favorite: true });
  drawMacroKeyboard();
}
export let macroShortcutPending = false;
export function macroDestination(workId) {
  const side =
    dock.input &&
    dock.term &&
    listing.sessions.find(
      (item) =>
        item.id === dock.sid &&
        item.work_id === workId &&
        item.runtime === "running" &&
        agents[item.agent].cli,
    );
  if (side) {
    if (dock.state?.runtimeId !== side.terminal_id)
      dock.state = {
        sid: side.id,
        ready: true,
        runtimeId: side.terminal_id,
        term: dock.term,
        inputQueue: Promise.resolve(),
      };
    dock.state.term = dock.term;
    return {
      workId,
      target: side,
      state: dock.state,
      runtimeId: side.terminal_id,
      side: true,
    };
  }
  const target = listing.sessions.find(
    (item) => item.id === selected && item.work_id === workId,
  );
  const state = target && terminalSessions.get(target.id);
  return { workId, target, state, runtimeId: state?.runtimeId };
}
export async function insertMacroText(destination, value) {
  const { workId, target, state, runtimeId, side } = destination;
  const validate = () => {
    const active = listing.sessions.find((item) => item.id === target?.id);
    if (
      !state?.ready ||
      state.exited ||
      (side ? dock.sid : selected) !== target?.id ||
      activeDocumentWork() !== workId ||
      active?.work_id !== workId ||
      active?.runtime !== "running" ||
      state.runtimeId !== runtimeId ||
      state.sid !== target.id
    )
      throw conversationChanged();
  };
  validate();
  const inserted = state.inputQueue.then(() => {
    validate();
    return rpc("macro_input", {
      session: target.id,
      terminal_id: runtimeId,
      work_id: workId,
      text: value,
    });
  });
  state.inputQueue = inserted.catch(() => {});
  await inserted;
  if (selectedWork) chooseWork(null);
  if ($("document-split").dataset.view === "document") documentView("both");
  state.term.focus();
  $("attachment-status").textContent = languageText(
    "지시문을 입력칸에 넣었습니다. Enter로 전송하세요.",
    "Instruction inserted. Press Enter to send.",
  );
}
function conversationChanged() {
  return Error(
    languageText(
      "이 업무의 실행 중인 대화에서 다시 눌러주세요. 대화가 바뀌었거나 종료되면 입력하지 않습니다.",
      "Use a running conversation in this work. The destination changed or stopped.",
    ),
  );
}
const used = (session) =>
  session.last_used_at || session.launched_at || session.created;
function workConversation(session, workId) {
  return (
    (session.work_id || null) === (workId || null) &&
    !session.hidden &&
    agents[session.agent].cli
  );
}
export function workConversations(workId) {
  return listing.sessions
    .filter((session) => workConversation(session, workId))
    .sort(
      (a, b) =>
        Number(b.runtime === "running") - Number(a.runtime === "running") ||
        used(b) - used(a),
    );
}
export function conversationPicker(workId) {
  const sessions = workConversations(workId);
  const picker = element("select");
  picker.setAttribute("aria-label", languageText("받을 대화", "Conversation"));
  const names = sessions.map((session) =>
    [session.title, agentName(session.agent), shortTime(used(session))]
      .filter(Boolean)
      .join(" · "),
  );
  const work = workTitle(workId);
  sessions.forEach((session, at) => {
    const option = new Option(
      ([selected, dock.sid].includes(session.id)
        ? languageText("지금 열린 대화 · ", "Open now · ")
        : "") +
        work +
        " › " +
        names[at] +
        (names.indexOf(names[at]) === names.lastIndexOf(names[at])
          ? ""
          : " · #" + session.id.slice(-6)) +
        (session.runtime === "running"
          ? languageText(" · 실행 중", " · running")
          : languageText(" · 종료됨", " · stopped")),
      session.id,
    );
    if (session.runtime !== "running") option.dataset.stopped = "1";
    picker.add(option);
  });
  if (!sessions.length)
    picker.add(
      new Option(
        languageText(
          "이 업무에 대화가 없습니다",
          "No conversation in this work",
        ),
        "",
      ),
    );
  if (sessions.some((session) => session.id === selected))
    picker.value = selected;
  return picker;
}
export function sendLabel(picker) {
  return !picker.value
    ? languageText("복사", "Copy")
    : picker.selectedOptions[0]?.dataset.stopped
      ? languageText("대화 열고 넣기", "Open conversation and insert")
      : languageText("대화에 넣기", "Insert into conversation");
}
export async function sendToConversation(workId, picker, value) {
  const sessionId = picker.value,
    running =
      listing.sessions.find((session) => session.id === sessionId)?.runtime ===
      "running";
  if (!running && !picker.selectedOptions[0]?.dataset.stopped)
    throw conversationChanged();
  if (documentWindow)
    await window.jipsa.insertInMain({ workId, sessionId, running, value });
  else await insertIntoConversation(workId, sessionId, running, value);
}
if (!documentWindow)
  window.jipsa.onInsert(({ workId, sessionId, running, value }) => {
    if (selectedWork !== workId) chooseWork(null);
    insertIntoConversation(workId, sessionId, running, value).catch(error);
  });
export async function insertIntoConversation(
  workId,
  sessionId,
  running,
  value,
) {
  const matches = (s) =>
    s?.id === sessionId &&
    workConversation(s, workId) &&
    (s.runtime === "running") === running;
  if (!matches(await latestSession(sessionId))) throw conversationChanged();
  await selectSession(sessionId);
  const target = current?.session;
  if (selected !== sessionId || !matches(target)) throw conversationChanged();
  const state = terminalSessions.get(sessionId);
  if (!running) await launch();
  await terminalReady(state, !running);
  await insertMacroText(
    {
      workId,
      target,
      state,
      runtimeId: state.runtimeId,
    },
    value,
  );
}
export async function insertMacroShortcut(id) {
  if (macroShortcutPending) return;
  const destination = macroDestination(activeDocumentWork());
  macroShortcutPending = true;
  hideMacroTooltip();
  drawMacroKeyboard();
  try {
    const result = await rpc("macro_prepare", {
      work_id: destination.workId,
      macro_id: id,
    });
    await insertMacroText(destination, result.prompt);
  } finally {
    macroShortcutPending = false;
    drawMacroKeyboard();
  }
}
function hideMacroTooltip() {
  const tooltip = $("macro-tooltip");
  if (tooltip.matches(":popover-open")) tooltip.hidePopover();
}
function showMacroTooltip(key, macro) {
  const tooltip = $("macro-tooltip");
  tooltip.replaceChildren(
    element("strong", macro.title),
    element("span", macroDescription(macro)),
    element(
      "small",
      languageText(
        "클릭하면 CLI 입력칸에 바로 넣습니다. Enter는 직접 누르세요. 끌어서 순서를 바꿉니다.",
        "Click to insert into CLI. Press Enter yourself. Drag to reorder.",
      ),
    ),
  );
  tooltip.showPopover();
  const rect = key.getBoundingClientRect();
  tooltip.style.left =
    Math.max(8, Math.min(rect.left, innerWidth - tooltip.offsetWidth - 8)) +
    "px";
  tooltip.style.top =
    Math.min(rect.bottom + 6, innerHeight - tooltip.offsetHeight - 8) + "px";
}
window.addEventListener("resize", hideMacroTooltip);
document.addEventListener(
  "scroll",
  (e) => {
    if (e.target === $("macro-keyboard")) hideMacroTooltip();
  },
  true,
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hideMacroTooltip();
});
function macroKeyDrag(key, id, ids) {
  key.onpointerdown = (event) => {
    if (event.button !== 0) return;
    delete key.dataset.dragged;
    const drag = navigationDragStart({
      group: "macros",
      id,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      target: null,
    });
    const move = (e) => {
      if (!drag.moved && !dragStarted(e.clientX - drag.x, e.clientY - drag.y))
        return;
      drag.moved = true;
      key.dataset.dragging = "true";
      hideMacroTooltip();
      for (const node of document.querySelectorAll("[data-drop]"))
        delete node.dataset.drop;
      const target = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest("[data-macro-key]");
      drag.target = null;
      if (target && target.dataset.macroKey !== id) {
        const rect = target.getBoundingClientRect();
        const after = e.clientX > rect.left + rect.width / 2;
        target.dataset.drop = after ? "after" : "before";
        drag.target = { id: target.dataset.macroKey, after };
      }
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", drop);
      document.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
      navigationDragEnd();
    };
    const drop = (e) => {
      move(e);
      stop();
      if (drag.moved) key.dataset.dragged = "true";
      if (
        drag.target &&
        navigationSaveOrder(
          "jipsa.macros.order",
          ids,
          id,
          drag.target.id,
          drag.target.after,
        )
      )
        drawMacroKeyboard();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", drop);
    document.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
  };
}
export function drawMacroKeyboard() {
  const host = $("macro-keyboard");
  if (!host) return;
  const items = navigationOrder(
    macroItems
      .filter((macro) => !macro.hidden)
      .sort(
        (a, b) =>
          Number(!!macroPreference(b.id).favorite) -
          Number(!!macroPreference(a.id).favorite),
      ),
    "jipsa.macros.order",
  );
  const signature = JSON.stringify([
    items,
    macroPreferences,
    macroPadExpanded,
    macroFolded,
    !!(activeDocumentWork() || selected),
    macroShortcutPending,
  ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  hideMacroTooltip();
  const toggle = $("macro-pad-toggle"),
    fold = $("macro-fold");
  const label = element("span");
  label.append(
    languageText("매크로", "Macros"),
    ...(macroFolded
      ? []
      : [
          element(
            "b",
            " · " +
              (macroPadExpanded
                ? languageText("전체", "All")
                : languageText("즐겨찾기", "Favorites")),
          ),
        ]),
  );
  toggle.replaceChildren(label);
  toggle.title = label.textContent;
  toggle.setAttribute("aria-expanded", String(macroPadExpanded));
  fold.className = "icon " + (macroFolded ? "icon-chev-down" : "icon-chev-up");
  fold.title = macroFolded
    ? languageText("매크로 줄 펼치기", "Show the macro row")
    : languageText("매크로 줄 접기", "Fold the macro row");
  fold.ariaLabel = fold.title;
  const keys = element("div", undefined, "macro-keys");
  const ids = items.map((macro) => macro.id);
  const shown = (macro) =>
    !!macroPreference(macro.id).favorite || macroPadExpanded;
  for (const macro of [
    ...items.filter((macro) => !macro.command),
    ...items.filter((macro) => macro.command),
  ]) {
    const favorite = !!macroPreference(macro.id).favorite;
    if (!favorite && !macroPadExpanded) continue;
    const key = button(
      macroLabel(macro),
      () => {
        if (key.dataset.dragged) delete key.dataset.dragged;
        else return insertMacroShortcut(macro.id);
      },
      "macro-key" +
        (favorite ? " favorite" : "") +
        (macro.command ? " macro-command" : ""),
    );
    if (macro.command) key.prepend(element("b", "!", "macro-bang"));
    if (favorite) key.prepend(element("span", "★", "macro-star"));
    if (
      macro.command &&
      !keys.querySelector(".macro-command") &&
      items.some((other) => !other.command && shown(other))
    )
      keys.append(element("span", undefined, "macro-key-gap"));
    key.dataset.macroKey = macro.id;
    macroKeyDrag(key, macro.id, ids);
    key.disabled = !(activeDocumentWork() || selected) || macroShortcutPending;
    key.setAttribute("aria-label", macroLabel(macro) + " · " + macro.title);
    key.setAttribute("aria-describedby", "macro-tooltip");
    key.onpointerenter = () => showMacroTooltip(key, macro);
    key.onpointerleave = hideMacroTooltip;
    key.onfocus = () => showMacroTooltip(key, macro);
    key.onblur = hideMacroTooltip;
    keys.append(key);
  }
  toggle.hidden = macroItems.every(
    (macro) => !!macroPreference(macro.id).favorite,
  );
  host.hidden = macroFolded || (!macroPadExpanded && !keys.childElementCount);
  const manage = button(
    languageText("관리", "Manage"),
    () => openMacros().catch(error),
    "macro-manage icon icon-sliders",
  );
  manage.id = "macro-manage";
  host.replaceChildren(keys, manage);
}
$("macro-pad-toggle").onclick = () => {
  if (macroFolded) macroFolded = false;
  else macroPadExpanded = !macroPadExpanded;
  localStorage.setItem("jipsa.macros.expanded", macroPadExpanded ? "1" : "0");
  localStorage.setItem("jipsa.macros.folded", macroFolded ? "1" : "0");
  drawMacroKeyboard();
};
$("macro-fold").onclick = () => {
  macroFolded = !macroFolded;
  localStorage.setItem("jipsa.macros.folded", macroFolded ? "1" : "0");
  drawMacroKeyboard();
};
export async function openMacros(initialMacro, prepared) {
  const workId = prepared?.work_id || activeDocumentWork() || null;
  if (workId !== (activeDocumentWork() || null))
    throw Error(
      languageText("먼저 업무를 선택하세요.", "Select a work first."),
    );
  const dialog = $("macros-dialog");
  if (dialog.open) return;
  hideMacroTooltip();
  const heading = element("div", undefined, "macro-heading");
  const titles = element("div");
  const title = element(
    "h2",
    prepared?.title || languageText("AI 매크로", "AI macros"),
  );
  title.id = "macros-title";
  titles.append(title, element("p", workTitle(workId), "muted"));
  const close = button("×", () => dialog.close(), "macro-close");
  close.setAttribute("aria-label", languageText("닫기", "Close"));
  heading.append(titles, close);
  const layout = element("div", undefined, "macro-layout");
  const choices = element("div", undefined, "macro-choices");
  const choiceList = element("div", undefined, "macro-choice-list");
  const add = button(
    languageText("+ 추가", "+ Add"),
    () => openMacroEditor(null, reloadChoices),
    "macro-add",
  );
  add.id = "macro-add";
  choices.append(add, choiceList);
  choices.setAttribute("role", "group");
  choices.setAttribute(
    "aria-label",
    languageText("매크로 선택", "Choose a macro"),
  );
  const preview = element("section", undefined, "macro-preview");
  const purpose = element("p", "", "macro-purpose");
  const label = element(
    "label",
    languageText("확인하고 수정할 지시문", "Review and edit the instruction"),
  );
  label.htmlFor = "macro-prompt";
  const input = element("textarea");
  input.id = "macro-prompt";
  input.rows = 13;
  input.maxLength = promptMaxLength;
  input.spellcheck = false;
  input.disabled = true;
  const count = element("span", "", "muted");
  count.id = "macro-length";
  const previewMeta = element("div", undefined, "macro-preview-meta");
  previewMeta.append(
    element(
      "span",
      languageText(
        "수정은 이번 지시에만 적용됩니다.",
        "Edits apply to this instruction.",
      ),
      "muted",
    ),
    count,
  );
  const options = element("div", undefined, "macro-options");
  const favorite = button(
    "",
    () => {
      if (!selectedMacro) return;
      saveMacroPreference(selectedMacro, {
        favorite: !macroPreference(selectedMacro).favorite,
      });
      updatePreferenceControls();
    },
    "macro-favorite",
  );
  favorite.id = "macro-favorite";
  const customization = element("details", undefined, "macro-customization");
  customization.append(
    element(
      "summary",
      languageText("버튼 이름·설명", "Button name and description"),
    ),
  );
  const aliasLabel = element(
    "label",
    languageText("버튼에 표시할 애칭", "Short button name"),
  );
  const alias = element("input");
  alias.id = "macro-alias";
  alias.maxLength = macroAliasMaxLength;
  alias.type = "text";
  aliasLabel.htmlFor = alias.id;
  const descriptionLabel = element(
    "label",
    languageText("마우스를 올렸을 때 설명", "Description on hover"),
  );
  const description = element("input");
  description.id = "macro-description";
  description.maxLength = macroDescriptionMaxLength;
  description.type = "text";
  descriptionLabel.htmlFor = description.id;
  const customNote = element(
    "small",
    languageText(
      "자동 저장됩니다. 비우면 기본 이름과 설명을 사용합니다. 지시문은 바뀌지 않습니다.",
      "Saved automatically. Leave empty for defaults. The instruction stays unchanged.",
    ),
    "muted",
  );
  customization.append(
    aliasLabel,
    alias,
    descriptionLabel,
    description,
    customNote,
  );
  alias.oninput = () =>
    selectedMacro && saveMacroPreference(selectedMacro, { alias: alias.value });
  description.oninput = () =>
    selectedMacro &&
    saveMacroPreference(selectedMacro, { description: description.value });
  const editOriginal = button(languageText("수정", "Edit"), async () => {
    const { macro } = await rpc("macro_read", {
      id: selectedMacro,
    });
    await openMacroEditor(
      macro,
      reloadChoices,
      !!macroItems.find((item) => item.id === selectedMacro)?.command,
    );
  });
  editOriginal.id = "macro-edit-original";
  const removeOriginal = button(languageText("삭제", "Delete"), async () => {
    const id = selectedMacro;
    const macro = macroItems.find((item) => item.id === id);
    if (
      !macro ||
      !confirm(
        languageText(
          `‘${macro.title}’ 매크로를 삭제할까요?`,
          `Delete “${macro.title}”?`,
        ),
      )
    )
      return;
    await rpc("macro_delete", { id });
    delete macroPreferences[id];
    localStorage.setItem("jipsa.macros", JSON.stringify(macroPreferences));
    await reloadChoices(null);
  });
  removeOriginal.id = "macro-delete";
  options.append(favorite, editOriginal, removeOriginal, customization);
  const referenceSection = element("details", undefined, "macro-references");
  referenceSection.append(
    element(
      "summary",
      languageText(
        "참고자료 추가 · 기존 기획서, Spec, Jira, Slack, Git",
        "Add references · existing plan, spec, Jira, Slack, Git",
      ),
    ),
  );
  const referenceLabel = element(
    "label",
    languageText(
      "이번 지시에 함께 보낼 링크·파일 경로 (한 줄에 하나)",
      "Links or file paths for this instruction (one per line)",
    ),
  );
  const references = element("textarea");
  references.id = "macro-references";
  references.rows = 3;
  references.placeholder = "https://…\n/…/existing-spec.md";
  referenceLabel.htmlFor = references.id;
  referenceLabel.append(references);
  const chooseFile = button(
    languageText("파일 선택", "Choose files"),
    async () => {
      const files = await window.jipsa.chooseWorkFiles();
      if (files?.length)
        references.value = [
          ...new Set([
            ...references.value.split("\n").filter(Boolean),
            ...files,
          ]),
        ].join("\n");
    },
  );
  chooseFile.id = "macro-reference-files";
  referenceSection.append(
    referenceLabel,
    chooseFile,
    element(
      "small",
      languageText(
        "아래 자료도 함께 전달합니다. 등록 문서는 기존 업무 CLI로 조회합니다. 이 목록은 이번 지시에만 적용됩니다.",
        "These references are included when inserting. Registered documents use the Work CLI. This list applies only to this instruction.",
      ),
      "muted",
    ),
  );
  preview.append(purpose, options, label, input, previewMeta, referenceSection);
  layout.append(choices, preview);
  const footer = element("div", undefined, "macro-footer");
  const destination = element("div", undefined, "macro-destination");
  const target = conversationPicker(workId);
  target.id = "macro-target";
  target.onchange = () => updateInput();
  destination.append(
    target,
    element(
      "small",
      languageText(
        "입력칸 뒤에 추가합니다. Enter는 직접 누르세요.",
        "Appends to the input. Press Enter yourself.",
      ),
    ),
  );
  const insert = button(
    "",
    async () => {
      const value = input.value;
      if (inserting || !value.trim()) return;
      inserting = true;
      updateInput();
      try {
        const result = await rpc("macro_compose", {
          text: value,
          references: (referenceSection.hidden ? "" : references.value)
            .split("\n")
            .map((value) => value.trim())
            .filter(Boolean)
            .map((value) => ({
              kind: /^[a-z][a-z0-9+.-]*:/i.test(value) ? "link" : "file",
              value,
            })),
        });
        if (!target.value) {
          await navigator.clipboard.writeText(result.prompt);
          dialog.close();
          error(
            Error(
              languageText(
                "보낼 글을 복사했습니다. 이 업무에 대화가 없으니 대화를 연 뒤 붙여 넣으세요.",
                "Copied. This work has no conversation; open one and paste it.",
              ),
            ),
          );
          return;
        }
        await sendToConversation(workId, target, result.prompt);
        for (const open of document.querySelectorAll("dialog"))
          if (open.matches(":modal")) open.close();
        terminal?.focus();
        await prepared?.sent?.();
      } finally {
        inserting = false;
        updateInput();
      }
    },
    "primary",
  );
  insert.id = "macro-insert";
  const drafts = new Map();
  let selectedMacro = null,
    request = 0,
    loading = true,
    inserting = false;
  function updatePreferenceControls() {
    const macro = macroItems.find((item) => item.id === selectedMacro);
    const preference = macroPreference(selectedMacro);
    favorite.textContent = languageText(
      preference.favorite ? "★ 즐겨찾기" : "☆ 즐겨찾기",
      preference.favorite ? "★ Favorite" : "☆ Favorite",
    );
    favorite.setAttribute("aria-pressed", String(!!preference.favorite));
    favorite.disabled = !macro;
    editOriginal.disabled = !macro;
    removeOriginal.hidden = !macro || macro.hidden;
    alias.value = typeof preference.alias === "string" ? preference.alias : "";
    alias.placeholder = macro?.title || "";
    description.value =
      typeof preference.description === "string" ? preference.description : "";
    description.placeholder = macro?.description || "";
  }
  function updateInput() {
    count.textContent = input.value.length + languageText("자", " characters");
    insert.textContent = sendLabel(target);
    insert.disabled =
      inserting ||
      loading ||
      !input.value.trim() ||
      input.value.length > input.maxLength;
  }
  input.oninput = () => {
    if (selectedMacro) drafts.set(selectedMacro, input.value);
    updateInput();
  };
  footer.append(destination, insert);
  dialog.replaceChildren(heading, layout, footer);
  dialog.showModal();
  updateInput();
  if (prepared) {
    choices.remove();
    options.remove();
    referenceSection.remove();
    layout.classList.add("instruction-only");
    purpose.textContent = prepared.description;
    input.value = prepared.prompt;
    input.disabled = false;
    loading = false;
    updateInput();
    return;
  }
  async function choose(macro) {
    const sequence = ++request;
    selectedMacro = macro.id;
    updatePreferenceControls();
    for (const item of choiceList.children)
      item.setAttribute(
        "aria-pressed",
        String(item.dataset.macro === macro.id),
      );
    purpose.textContent = macro.description;
    referenceSection.hidden = !!macro.command;
    input.value = "";
    loading = true;
    input.disabled = true;
    updateInput();
    try {
      const result = drafts.has(macro.id)
        ? { prompt: drafts.get(macro.id) }
        : await rpc("macro_prepare", {
            work_id: workId,
            macro_id: macro.id,
          });
      if (sequence !== request || !dialog.open) return;
      input.value = result.prompt;
    } finally {
      if (sequence === request) {
        loading = false;
        input.disabled = false;
        updateInput();
      }
    }
  }
  function drawChoices() {
    choiceList.replaceChildren();
    for (const command of [false, true]) {
      choiceList.append(
        element(
          "small",
          command
            ? languageText("명령어", "Commands")
            : languageText("AI 매크로", "AI macros"),
          "macro-choice-group",
        ),
      );
      for (const macro of macroItems) {
        if (macro.hidden && macro.id !== initialMacro) continue;
        if (!!macro.command !== command) continue;
        const item = button(
          macro.title,
          () => choose(macro),
          "macro-choice" + (command ? " macro-command-choice" : ""),
        );
        item.dataset.macro = macro.id;
        item.setAttribute("aria-pressed", "false");
        choiceList.append(item);
      }
    }
    const addCommand = button(
      languageText("+ 명령어 추가", "+ Add a command"),
      () => openMacroEditor(null, reloadChoices, true),
      "macro-add",
    );
    addCommand.id = "macro-add-command";
    choiceList.append(addCommand);
  }
  async function reloadChoices(macro) {
    await loadMacroItems(true);
    if (macro) {
      drafts.delete(macro.id);
      if (!macroPreferences[macro.id])
        saveMacroPreference(macro.id, { favorite: true });
    }
    drawMacroKeyboard();
    if (!dialog.open) return;
    drawChoices();
    await choose(
      macroItems.find((item) => item.id === macro?.id) || macroItems[0],
    );
  }
  try {
    await loadMacroItems();
    if (!dialog.open) return;
    drawChoices();
    await choose(
      macroItems.find((m) => m.id === initialMacro) || macroItems[0],
    );
  } catch (e) {
    error(e);
  }
}
$("open-macros").onclick = () => openMacros().catch(error);

async function openMacroEditor(macro, saved, command = false) {
  const dialog = $("macro-editor-dialog");
  if (dialog.open) return;
  const heading = element("div", undefined, "macro-heading");
  const title = element(
    "h2",
    command
      ? macro
        ? languageText("명령어 수정", "Edit command")
        : languageText("명령어 추가", "Add a command")
      : macro
        ? languageText("매크로 수정", "Edit macro")
        : languageText("매크로 추가", "Add a macro"),
  );
  title.id = "macro-editor-title";
  const form = element("form", undefined, "macro-editor-form");
  const name = element("input");
  name.id = "macro-editor-name";
  name.maxLength = macroNameMaxLength;
  name.required = true;
  name.value = macro ? macroLabel(macro) : "";
  const description = element("input");
  description.id = "macro-editor-description";
  description.maxLength = macroDescriptionMaxLength;
  description.value = macro ? macroDescription(macro) : "";
  const instruction = element(command ? "input" : "textarea");
  instruction.id = "macro-editor-instruction";
  instruction.maxLength = promptMaxLength;
  if (command) instruction.type = "text";
  else instruction.rows = 10;
  instruction.required = true;
  instruction.spellcheck = false;
  instruction.value = command
    ? (macro?.instruction || "").replace(/^!/, "")
    : macro?.instruction || "";
  for (const [control, label] of [
    [name, languageText("이름", "Name")],
    [
      description,
      languageText("마우스를 올렸을 때 설명", "Description on hover"),
    ],
    [
      instruction,
      command
        ? languageText(
            "명령 (한 줄, 앞의 !는 자동으로 붙음)",
            "Command (one line; the leading ! is added for you)",
          )
        : languageText("반복해서 사용할 지시문", "Reusable instruction"),
    ],
  ]) {
    const field = element("label", label);
    field.htmlFor = control.id;
    field.append(control);
    form.append(field);
  }
  const context = element("input");
  context.type = "checkbox";
  context.id = "macro-editor-context";
  context.checked = !!macro?.include_context;
  const contextLabel = element("label", undefined, "macro-context-option");
  contextLabel.append(
    context,
    element(
      "span",
      languageText(
        "현재 업무와 문서 조회 안내 덧붙이기",
        "Append current Work and document lookup instructions",
      ),
    ),
  );
  const count = element("small", "", "muted");
  const updateCount = () =>
    (count.textContent =
      instruction.value.length +
      languageText(
        ` / ${instruction.maxLength}자 · 줄바꿈 그대로 저장`,
        ` / ${instruction.maxLength} characters · line breaks preserved`,
      ));
  instruction.oninput = updateCount;
  updateCount();
  if (command) instruction.classList.add("macro-command-input");
  form.append(
    ...(command ? [] : [count, contextLabel]),
    element(
      "p",
      languageText(
        "모든 업무에서 사용할 수 있습니다. 저장 후 버튼으로 바로 넣고 Enter는 직접 누르세요.",
        "Available in every work. Click its button to insert, then press Enter yourself.",
      ),
      "muted",
    ),
  );
  const values = () => ({
    title: name.value,
    description: description.value,
    instruction: command
      ? "!" + instruction.value.trim().replace(/^!/, "")
      : instruction.value,
    include_context: !command && context.checked,
  });
  const original = JSON.stringify(values());
  let saving = false;
  const cancel = () => {
    if (saving) return;
    if (
      JSON.stringify(values()) === original ||
      confirm(
        languageText(
          "저장하지 않은 매크로 변경을 버릴까요?",
          "Discard unsaved macro changes?",
        ),
      )
    )
      dialog.close();
  };
  dialog.oncancel = (event) => {
    event.preventDefault();
    cancel();
  };
  const close = button("×", cancel, "macro-close");
  close.setAttribute("aria-label", languageText("닫기", "Close"));
  heading.append(title, close);
  const footer = element("div", undefined, "macro-footer");
  const save = element(
    "button",
    languageText("매크로 저장", "Save macro"),
    "primary",
  );
  save.type = "submit";
  save.id = "macro-editor-save";
  footer.append(button(languageText("취소", "Cancel"), cancel), save);
  form.append(footer);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    save.disabled = true;
    try {
      const result = await rpc("macro_save", { id: macro?.id, ...values() });
      if (macro) saveMacroPreference(macro.id, { alias: "", description: "" });
      dialog.close();
      await saved(result.macro);
    } catch (e) {
      error(e);
    } finally {
      saving = false;
      save.disabled = false;
    }
  };
  dialog.replaceChildren(heading, form);
  dialog.showModal();
  name.focus();
}
exposeToScripts(
  {
    drawMacroKeyboard,
    insertIntoConversation,
    insertMacroShortcut,
    macroDescription,
    macroPreference,
    openMacros,
    readMacroPreferences,
    saveMacroPreference,
  },
  {
    macroItems: () => macroItems,
    macroPreferences: () => macroPreferences,
    macroShortcutPending: () => macroShortcutPending,
  },
);
