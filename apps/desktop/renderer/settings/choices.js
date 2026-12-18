export const settingsSections = /** @type {const} */ ([
  "화면",
  "터미널",
  "AI 대화",
  "AI 매크로",
  "기보",
  "언어",
  "사용법",
]);
/** @satisfies {Record<string,{title:string, place:typeof settingsSections[number], fallback:string, options:string[][]}>} */
export const viewSettings = {
  "jipsa.view.theme": {
    title: "테마",
    place: "화면",
    fallback: "clear",
    options: [
      ["clear", "맑음"],
      ["chalk", "백지"],
      ["linen", "미색"],
      ["mist", "안개"],
      ["pearl", "진주"],
      ["github", "GitHub Light"],
      ["one", "One Light"],
      ["latte", "Catppuccin Latte"],
      ["hanji", "한지"],
    ],
  },
  "jipsa.view.mode": {
    title: "화면 모드",
    place: "화면",
    fallback: "light",
    options: [
      ["light", "라이트"],
      ["dark", "다크"],
      ["system", "시스템 따라가기"],
    ],
  },
  "jipsa.view.terminalFont": {
    title: "터미널 글꼴",
    place: "터미널",
    fallback: "d2coding",
    options: [
      ["d2coding", "D2Coding"],
      ["nanum", "나눔고딕코딩"],
    ],
  },
  "jipsa.view.terminalSize": {
    title: "터미널 글자",
    place: "터미널",
    fallback: "14",
    options: [
      ["13", "작게"],
      ["14", "보통"],
      ["16", "크게"],
    ],
  },
  "jipsa.view.dragCopy": {
    title: "드래그하면 복사",
    place: "터미널",
    fallback: "off",
    options: [
      ["off", "끔"],
      ["on", "켬"],
    ],
  },
  "jipsa.view.conversationMemos": {
    title: "대화 화면의 메모",
    place: "화면",
    fallback: "on",
    options: [
      ["off", "끔"],
      ["on", "켬"],
    ],
  },
  "jipsa.view.conversationMemoFold": {
    title: "대화 화면의 메모 접기 버튼",
    place: "화면",
    fallback: "on",
    options: [
      ["off", "끔"],
      ["on", "켬"],
    ],
  },
  "jipsa.view.glancePeriod": {
    title: "주간 보고 화면의 기본 기간",
    place: "화면",
    fallback: "14",
    options: [
      ["7", "1주"],
      ["14", "2주"],
      ["28", "4주"],
    ],
  },
  "jipsa.view.duePeriod": {
    title: "리마인더(카드)에 미리 보여 줄 기간",
    place: "화면",
    fallback: "7",
    options: [
      ["7", "1주"],
      ["14", "2주"],
      ["21", "3주"],
      ["28", "4주"],
    ],
  },
};
export const viewChoices = Object.entries(viewSettings).map(
  ([key, setting]) => ({ key, ...setting }),
);
/** @param {string} key @param {string[][]} options */
export function savedChoice(key, options, fallback = options[0][0]) {
  const value = localStorage.getItem(key);
  return value !== null && options.some(([option]) => option === value)
    ? value
    : fallback;
}
/** @param {keyof typeof viewSettings} key */
export function viewChoice(key) {
  const { fallback, options } = viewSettings[key];
  return savedChoice(key, options, fallback);
}
export const systemDark = globalThis.matchMedia?.(
  "(prefers-color-scheme: dark)",
);
export function applyTheme() {
  const mode = viewChoice("jipsa.view.mode");
  document.documentElement.dataset.theme = viewChoice("jipsa.view.theme");
  document.documentElement.dataset.mode =
    mode === "system" ? (systemDark?.matches ? "dark" : "light") : mode;
}
applyTheme();
