import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  mac,
  rpc,
} from "../common.js";
import { applyDockView } from "../dock.js";
import { t, uiLanguage } from "../i18n.js";
import { applyTerminalView } from "../terminal/index.js";
import { applyTheme, viewChoice, viewChoices } from "./choices.js";
function applyHeadingFont() {
  document.documentElement.style.setProperty(
    "--heading",
    viewChoice("jipsa.view.heading") === "serif"
      ? '"AppleMyungjo", "Nanum Myeongjo", serif'
      : "var(--ui-font)",
  );
}
applyHeadingFont();
const memoOpacityKey = "jipsa.view.memoOpacity";
function memoOpacity() {
  const value = Number(localStorage.getItem(memoOpacityKey));
  return value >= 30 && value <= 100 ? value : 100;
}
function applyMemoOpacity() {
  document.documentElement.style.setProperty(
    "--memo-card-opacity",
    String(memoOpacity() / 100),
  );
}
applyMemoOpacity();
const guide = {
  philosophy: "AI가 일을 관리하고, 유저는 결정합니다.",
  principles: [
    "Jipsa는 AI와 하는 일에 애자일을 가져와요. 스토리와 Task로 나누고, 완료 조건을 적고, 보드에서 옮겨요.",
    "일 하나는 업무 하나예요. 그 일의 대화, 문서, 카드가 한곳에 모여요.",
    "카드에 왜 하는지와 정한 것이 남아서, 새 대화의 AI도 이어서 해요.",
    "보드는 AI가 챙기고, 끝난 카드는 근거를 적어 닫아요.",
    "업무와 대화를 지우는 건 User만 할 수 있어요.",
  ],
  abilities: [
    "업무 관리: 일 하나에 대화, 문서, 메모를 모아 두고, 다시 열면 이어서 해요.",
    "보드 관리: 스토리와 Task를 보드, 지도, 목록으로 보고, User의 답을 기다리는 카드는 결재판에 모여요.",
    "기보 관리: AI가 답하는 동안 무엇을 읽고, 고치고, 실행했는지 차례대로 봐요.",
    "일정 관리: 마감일과 리마인더, 주간 보고, 당일 보고로 할 일을 챙겨요.",
    "배포 관리: 함께 내보낼 변경과 PR을 묶고, 서비스를 내보낼 순서를 정해요.",
    "매크로 관리: 자주 쓰는 지시를 매크로로 만들어 두고, 대화에서 버튼 하나로 입력칸에 넣어요.",
  ],
  limits: [
    "Jipsa는 AI에게 업무 보드, 문서, jipsa 사용 안내를 줄 뿐, AI가 보드를 챙기도록 강제하지는 않아요. 보드를 실제 진행에 맞게 두는 건 AI와 User의 몫이에요.",
    "AI가 보드 정리를 빠뜨리면 대화에서 보드를 맞추라고 말해요. 매크로 줄의 'Jipsa guide 재입력'을 넣고 Enter를 누르면 AI가 사용 안내와 업무 보드를 다시 읽고 어긋난 카드를 고쳐요.",
    "Jipsa의 데이터는 User의 컴퓨터(~/.jipsa, Windows는 %USERPROFILE%\\.jipsa)에만 저장돼요. 대화는 Claude Code와 Codex가 평소처럼 자기 서비스와 주고받아요.",
    "Windows 안의 Linux 환경인 WSL에 설치한 Claude Code나 Codex는 Jipsa에서 쓸 수 없어요. Claude Code나 Codex를 Windows에 직접 설치해 주세요.",
    "Claude Code는 30일 동안 바뀌지 않은 대화 파일을 스스로 지워서, 그 뒤엔 Jipsa에서도 그 대화를 검색할 수 없어요. 대화를 더 오래 두려면 ~/.claude/settings.json의 cleanupPeriodDays를 직접 늘리고, 기보는 설정 › 기보의 보관 기간만큼 Jipsa가 따로 남겨요.",
  ],
};
const places = {
  "jipsa.view.theme": "화면",
  "jipsa.view.heading": "화면",
  "jipsa.view.glancePeriod": "화면",
  "jipsa.view.duePeriod": "화면",
  "jipsa.view.conversationMemos": "화면",
  "jipsa.view.conversationMemoFold": "화면",
  "jipsa.view.terminalFont": "터미널",
  "jipsa.view.terminalSize": "터미널",
  "jipsa.view.dragCopy": "터미널",
};
const dialog = element("dialog"),
  nav = element("nav", undefined, "settings-nav"),
  panel = element("div", undefined, "settings-panel"),
  closer = button("×", () => dialog.close(), "settings-close");
dialog.id = "settings-dialog";
dialog.setAttribute("closedby", "any");
dialog.setAttribute("aria-label", t("설정"));
closer.title = t("닫기");
closer.setAttribute("aria-label", closer.title);
dialog.append(nav, panel, closer);
document.body.append(dialog);
let activity = null,
  claude = null;
function choose(key, value) {
  localStorage.setItem(key, value);
  applyTheme();
  applyHeadingFont();
  applyTerminalView().then(applyDockView);
  drawSettings();
}
function keep(patch) {
  rpc("activity_settings", { ...activity, ...patch }).then((settings) => {
    activity = settings;
    drawSettings();
  }, error);
}
function idle(value) {
  rpc("claude_settings", { idle_compaction: value }).then((settings) => {
    claude = settings;
    drawSettings();
  }, error);
}
function segmented(options, chosen, pick, mark) {
  const group = element("span", undefined, "settings-seg");
  group.setAttribute("role", "radiogroup");
  for (const [value, label] of options) {
    const item = button(label, () => pick(value));
    item.setAttribute("role", "radio");
    item.setAttribute("aria-checked", String(value === chosen));
    mark(item, value);
    group.append(item);
  }
  return group;
}
function row(label, control, note) {
  const node = element("div", undefined, "settings-row"),
    name = element("span", t(label));
  if (note) name.append(element("small", t(note)));
  node.append(name, control);
  return node;
}
function markSection() {
  const first = panel.firstElementChild,
    shown =
      [...panel.children].find(
        (section) =>
          section.offsetTop + section.offsetHeight - first.offsetTop >
          panel.scrollTop + 1,
      ) ?? first;
  for (const jump of nav.children)
    if (jump.dataset.section === shown.dataset.section)
      jump.setAttribute("aria-current", "true");
    else jump.removeAttribute("aria-current");
}
panel.onscroll = markSection;
export function drawSettings() {
  const sections = new Map(
    ["화면", "터미널", "AI 대화", "AI 매크로", "기보", "언어", "사용법"].map(
      (title) => [title, []],
    ),
  );
  for (const { title, key, options } of viewChoices) {
    const chosen = viewChoice(key);
    let control;
    if (key === "jipsa.view.theme") {
      control = element("select");
      control.id = "settings-theme";
      for (const [value, label] of options)
        control.add(new Option(t(label), value));
      control.value = chosen;
      control.onchange = () => choose(key, control.value);
    } else
      control = segmented(
        options.map(([value, label]) => [value, t(label)]),
        chosen,
        (value) => choose(key, value),
        (item, value) => (item.dataset.view = key + ":" + value),
      );
    sections.get(places[key]).push(row(title, control));
  }
  sections
    .get("화면")
    .push(
      row(
        "앱 크기",
        element(
          "span",
          "⌘ + · ⌘ − · ⌘ 0".replaceAll("⌘", mac ? "⌘" : "Ctrl"),
          "settings-hint",
        ),
      ),
    );
  const opacity = element("input");
  opacity.type = "range";
  opacity.id = "settings-memo-opacity";
  opacity.min = "30";
  opacity.max = "100";
  opacity.step = "5";
  opacity.value = String(memoOpacity());
  const opacityValue = element("span", opacity.value + "%", "settings-hint");
  opacity.oninput = () => {
    localStorage.setItem(memoOpacityKey, opacity.value);
    opacityValue.textContent = opacity.value + "%";
    applyMemoOpacity();
  };
  const opacityControl = element("span", undefined, "settings-range");
  opacityControl.append(opacity, opacityValue);
  sections
    .get("화면")
    .push(
      row(
        "카드 위 포스트잇 투명도",
        opacityControl,
        "마우스를 올리거나 옮기는 동안에는 불투명해집니다.",
      ),
    );
  sections.get("AI 대화").push(
    row(
      "쉬는 동안 압축 (Claude)",
      segmented(
        [
          [true, t("켬 · Claude 기본")],
          [false, t("끔")],
        ],
        claude?.idle_compaction,
        idle,
        (item, value) => (item.dataset.idle = value),
      ),
      "20만 토큰이 넘는 대화가 1시간쯤 쉬면 Claude가 스스로 압축합니다. 끄면 쉬었다가 보내는 첫 메시지가 느려지고 사용량을 더 씁니다. 새로 시작하거나 이어 가는 대화부터 적용됩니다.",
    ),
  );
  sections
    .get("AI 매크로")
    .push(
      row(
        "매크로",
        $("open-macros"),
        "자주 쓰는 지시를 만들고 고칩니다. 열린 대화로 보냅니다.",
      ),
    );
  const days = [7, 30, 90];
  if (activity?.days && !days.includes(activity.days)) days.push(activity.days);
  sections.get("기보").push(
    row(
      "보관 기간",
      segmented(
        [
          ...days
            .sort((a, b) => a - b)
            .map((value) => [
              value,
              uiLanguage === "en" ? value + " days" : value + "일",
            ]),
          [null, t("무제한")],
        ],
        activity?.days,
        (value) => keep({ days: value }),
        (item, value) => (item.dataset.keep = value ?? "forever"),
      ),
    ),
    row(
      "실시간 기보 기록",
      segmented(
        [
          [false, t("끔")],
          [true, t("켬")],
        ],
        activity?.capture,
        (value) => keep({ capture: value }),
        (item, value) => (item.dataset.capture = value),
      ),
    ),
  );
  sections.get("언어").push(row("화면 언어", $("ui-language")));
  const about = element("div", undefined, "settings-guide");
  about.append(
    element("h4", t("철학")),
    element("p", t(guide.philosophy)),
    element("ol"),
    element("h4", t("할 수 있는 것")),
    element("ul"),
    element("h4", t("한계")),
    element("ul"),
    element("p", t("판") + " " + window.jipsa.build, "muted settings-build"),
  );
  const check = button(t("업데이트 확인"), async () => {
    check.disabled = true;
    check.textContent = t("확인하는 중…");
    dialog.querySelector(".dialog-error")?.remove();
    try {
      const result = await rpc("app_update");
      check.replaceWith(
        t(
          result.update === "latest"
            ? "최신 판입니다."
            : "새 판을 받았습니다. Jipsa를 끄면 잠시 뒤 새 판으로 저절로 다시 켜집니다. 직접 열지 말고 기다려 주세요.",
        ),
      );
    } catch (e) {
      check.disabled = false;
      check.textContent = t("업데이트 확인");
      error(e);
    }
  });
  about.querySelector(".settings-build").append(" ", check);
  const [abilities, limits] = about.querySelectorAll("ul");
  for (const line of guide.principles)
    about.querySelector("ol").append(element("li", t(line)));
  for (const line of guide.abilities) abilities.append(element("li", t(line)));
  for (const line of guide.limits) limits.append(element("li", t(line)));
  sections.get("사용법").push(about);
  const top = panel.scrollTop,
    focused = [...panel.querySelectorAll(".settings-row")].indexOf(
      document.activeElement?.closest(".settings-row"),
    );
  panel.replaceChildren();
  nav.replaceChildren();
  for (const [title, rows] of sections) {
    const section = element("section", undefined, "settings-section");
    section.dataset.section = title;
    section.append(element("h3", t(title)), ...rows);
    panel.append(section);
    const jump = button(t(title), () =>
      section.scrollIntoView({ block: "start" }),
    );
    jump.dataset.section = title;
    nav.append(jump);
  }
  panel.scrollTop = top;
  panel
    .querySelectorAll(".settings-row")
    [focused]?.querySelector('[aria-checked="true"], select')
    ?.focus();
  markSection();
}
export function openSettings() {
  dialog.showModal();
  Promise.all([rpc("activity_settings"), rpc("claude_settings")]).then(
    ([kept, agent]) => {
      activity = kept;
      claude = agent;
      drawSettings();
    },
    error,
  );
}
drawSettings();
const gear = button("", openSettings, "icon icon-gear");
gear.id = "view-menu";
gear.title = t("설정");
gear.setAttribute("aria-label", gear.title);
document.querySelector(".navigation-foot").append(gear);
exposeToScripts({ drawSettings, openSettings }, {});
