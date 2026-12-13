export const settingsSections = /** @type {const} */ ([
  "화면",
  "터미널",
  "AI 대화",
  "AI 매크로",
  "기보",
  "언어",
  "사용법",
]);
/** @satisfies {{title:string, key:string, place:typeof settingsSections[number], fallback:string, options:string[][]}[]} */
export const viewChoices = [
  {
    title: "테마",
    key: "jipsa.view.theme",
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
  {
    title: "터미널 글꼴",
    key: "jipsa.view.terminalFont",
    place: "터미널",
    fallback: "d2coding",
    options: [
      ["d2coding", "D2Coding"],
      ["nanum", "나눔고딕코딩"],
    ],
  },
  {
    title: "터미널 글자",
    key: "jipsa.view.terminalSize",
    place: "터미널",
    fallback: "14",
    options: [
      ["13", "작게"],
      ["14", "보통"],
      ["16", "크게"],
    ],
  },
  {
    title: "드래그하면 복사",
    key: "jipsa.view.dragCopy",
    place: "터미널",
    fallback: "off",
    options: [
      ["off", "끔"],
      ["on", "켬"],
    ],
  },
  {
    title: "대화 화면의 메모",
    key: "jipsa.view.conversationMemos",
    place: "화면",
    fallback: "on",
    options: [
      ["off", "끔"],
      ["on", "켬"],
    ],
  },
  {
    title: "대화 화면의 메모 접기 버튼",
    key: "jipsa.view.conversationMemoFold",
    place: "화면",
    fallback: "on",
    options: [
      ["off", "끔"],
      ["on", "켬"],
    ],
  },
  {
    title: "주간 보고 화면의 기본 기간",
    key: "jipsa.view.glancePeriod",
    place: "화면",
    fallback: "14",
    options: [
      ["7", "1주"],
      ["14", "2주"],
      ["28", "4주"],
    ],
  },
  {
    title: "리마인더(카드)에 미리 보여 줄 기간",
    key: "jipsa.view.duePeriod",
    place: "화면",
    fallback: "7",
    options: [
      ["7", "1주"],
      ["14", "2주"],
      ["21", "3주"],
      ["28", "4주"],
    ],
  },
];
export function savedChoice(key, options, fallback = options[0][0]) {
  const value = localStorage.getItem(key);
  return options.some(([option]) => option === value) ? value : fallback;
}
export function viewChoice(key) {
  const { fallback, options } = viewChoices.find(
    (choice) => choice.key === key,
  );
  return savedChoice(key, options, fallback);
}
export function applyTheme() {
  document.documentElement.dataset.theme = viewChoice("jipsa.view.theme");
}
applyTheme();
