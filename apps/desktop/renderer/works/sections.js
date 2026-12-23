import {
  button,
  element,
  error,
  exposeToScripts,
  notice,
  rpc,
  selected,
} from "../common.js";
import { t, uiLanguage } from "../i18n.js";
import { openLink } from "../links.js";
import { insertIntoConversation, workConversations } from "../macros/index.js";
import {
  navigationAction,
  navigationAttach,
  navigationBusy,
  navigationMenu,
  navigationOrder,
  navigationStored,
  toggleStored,
} from "../navigation.js";
import { ago } from "../time.js";
import { draw } from "../workspace.js";
const foldedKey = "jipsa.sections.folded",
  opened = new Set();
let sections = [],
  signature = "[]";
export async function refreshSections() {
  const next = (await rpc("section_list")).sections,
    now = JSON.stringify(next);
  if (now === signature || navigationBusy()) return;
  signature = now;
  sections = next;
  draw();
}
const every = (minutes) =>
  uiLanguage === "en" ? `every ${minutes} min` : minutes + "분마다";
async function say(workId, text) {
  const conversations = workConversations(workId),
    to =
      conversations.find((session) => session.id === selected) ??
      conversations[0];
  if (!to) throw Error(t("이 업무에 대화가 없습니다. 새 대화를 먼저 여세요"));
  await insertIntoConversation(workId, to.id, to.runtime === "running", text);
}
const named = (section, ko, en) =>
  uiLanguage === "en" ? en(section.name) : ko(section.name);
export const askForSection = (workId) =>
  say(
    workId,
    uiLanguage === "en"
      ? "Make a section under this Work that shows: "
      : "이 업무 아래에 칸을 만들어 줘. 보여 줄 것: ",
  );
const askToChange = (section) =>
  say(
    section.work_id,
    named(
      section,
      (name) => `이 업무의 '${name}' 칸을 바꿔 줘. 바꿀 것: `,
      (name) => `Change the '${name}' section of this Work: `,
    ),
  );
const askToFix = (section) =>
  say(
    section.work_id,
    named(
      section,
      (name) =>
        `이 업무의 '${name}' 칸이 내용을 받아 오지 못하고 있어. 고쳐 줘.`,
      (name) =>
        `The '${name}' section of this Work cannot get its content. Fix it.`,
    ),
  );
async function remove(section) {
  await rpc("section_delete", { id: section.id });
  await refreshSections();
  notice(
    named(
      section,
      (name) => `'${name}' 칸을 지웠습니다`,
      (name) => `Deleted the '${name}' section`,
    ),
    {
      label: t("되돌리기"),
      run: async () => {
        await rpc("section_restore", { id: section.id });
        await refreshSections();
      },
    },
  );
}
function progress({ done, total, label }) {
  const text = element("div", undefined, "section-count"),
    track = element("div", undefined, "section-track"),
    bar = element("span");
  text.append(element("b", done + " / " + total));
  if (label) text.append(" ", element("small", label));
  bar.style.width = (total ? (done / total) * 100 : 0) + "%";
  track.append(bar);
  return [text, track];
}
function row(section, item) {
  const key = section.id + ":" + item.text,
    more = item.detail || item.link || item.say,
    open = more && opened.has(key),
    line = button(
      "",
      () => {
        if (!more) return;
        if (open) opened.delete(key);
        else opened.add(key);
        draw();
      },
      "section-row",
    ),
    dot = element("i");
  dot.dataset.state = item.state ?? "none";
  line.append(dot, element("span", item.text));
  if (item.side) line.append(element("small", item.side));
  line.title = item.text + (item.side ? " · " + item.side : "");
  if (more) line.setAttribute("aria-expanded", String(open));
  if (!open) return [line];
  const detail = element("div", undefined, "section-detail"),
    actions = element("div", undefined, "section-actions");
  if (item.detail) detail.append(element("p", item.detail));
  if (item.link)
    actions.append(button(t("열기"), () => openLink(item.link, selected)));
  if (item.say)
    actions.append(
      button(t("대화에 넣기"), () => say(section.work_id, item.say)),
    );
  if (actions.children.length) detail.append(actions);
  return [line, detail];
}
function content(section) {
  const { rows } = section.result;
  if (!rows) return progress(section.result);
  return rows.length
    ? rows.flatMap((item) => row(section, item))
    : [element("p", t("없음"), "muted section-none")];
}
function latest({ rows, done, total }) {
  if (!rows) return done + " / " + total;
  return rows.find((item) => item.state === "bad")?.side ?? String(rows.length);
}
function showSection(section) {
  const dialog = element("dialog", undefined, "section-dialog"),
    preview = element("div", undefined, "work-section"),
    facts = element("dl"),
    actions = element("div", undefined, "dialog-actions"),
    close = button(t(section.approved ? "닫기" : "나중에"), () =>
      dialog.close(),
    );
  preview.inert = true;
  preview.append(...content(section));
  for (const [name, value] of [
    ["하는 일", section.about],
    ["새로 받는 간격", every(section.minutes)],
    ["명령", section.command],
    ["실행하는 폴더", section.cwd],
  ])
    facts.append(
      element("dt", t(name)),
      element("dd", value, name === "명령" ? "section-command" : undefined),
    );
  actions.append(close);
  if (!section.approved) {
    const on = button(
      t("켜기"),
      async () => {
        await rpc("section_approve", {
          id: section.id,
          command: section.command,
        });
        dialog.close();
        await refreshSections();
      },
      "primary",
    );
    actions.append(on);
  }
  dialog.append(
    element("h2", section.name),
    element(
      "p",
      t(
        section.approved
          ? "켜져 있는 칸입니다. 마지막으로 받은 결과입니다."
          : "AI가 만든 칸입니다. 켜면 Jipsa가 아래 명령을 이 컴퓨터에서 반복해 실행합니다. AI가 한 번 돌려 본 결과입니다.",
      ),
      "muted",
    ),
    preview,
    facts,
    actions,
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
export function workSections(workId) {
  const mine = navigationOrder(
      sections.filter((section) => section.work_id === workId),
      "jipsa.sections.order." + workId,
    ),
    folded = navigationStored(foldedKey);
  return mine.map((section) => {
    const box = element("div", undefined, "work-section"),
      head = element("div", undefined, "section-head"),
      open = section.approved && !folded.includes(section.id),
      { menu, more } = navigationMenu(t("칸 메뉴") + " · " + section.name),
      fold = button(
        section.name,
        () => {
          if (!section.approved) return showSection(section);
          toggleStored(foldedKey, section.id);
          draw();
        },
        "fold section-name",
      ),
      gone = button("×", () => remove(section), "navigation-more");
    box.dataset.section = section.id;
    fold.setAttribute("aria-expanded", String(open));
    fold.title =
      section.name +
      "\n" +
      section.about +
      "\n" +
      every(section.minutes) +
      " · " +
      ago(section.ran);
    gone.title = t("칸 지우기");
    gone.setAttribute("aria-label", gone.title + " · " + section.name);
    head.append(fold);
    if (!section.approved)
      head.append(
        button(t("켜기"), () => showSection(section), "section-turn-on"),
      );
    else if (!open)
      head.append(
        element(
          "small",
          section.failed ? "!" : latest(section.result),
          section.failed ? "section-failed" : undefined,
        ),
      );
    if (section.approved)
      navigationAction(menu, t("지금 새로 받기"), async () => {
        await rpc("section_run", { id: section.id });
        await refreshSections();
      });
    navigationAction(menu, t("AI에게 바꿔 달라고 하기"), () =>
      askToChange(section),
    );
    navigationAction(menu, t("하는 일과 명령 보기"), () =>
      showSection(section),
    );
    navigationAction(menu, t("칸 지우기"), () => remove(section));
    head.append(more, gone, menu);
    navigationAttach(head, menu, {
      key: "jipsa.sections.order." + workId,
      id: section.id,
      ids: mine.map(({ id }) => id),
    });
    box.append(head);
    if (open) {
      if (section.failed) {
        const failed = element("div", undefined, "section-failed");
        failed.append(
          element("p", t(section.failed)),
          button(t("AI에게 고쳐 달라고 하기"), () => askToFix(section)),
        );
        box.append(failed);
      }
      box.append(...content(section));
    }
    return box;
  });
}
exposeToScripts({ refreshSections }, {});
