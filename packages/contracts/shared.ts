export const cliName = "jipsa";
export const imageMaxBytes = 20 * 1024 * 1024;
export const imageMimeTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
} as const;
export function pictureFile(file: { type: string }) {
  return file.type.startsWith("image/");
}
export function imageFile(file: { type: string }) {
  return Object.values<string>(imageMimeTypes).includes(file.type);
}
type ImageExtension = keyof typeof imageMimeTypes;
const imageSignatures: Record<ImageExtension, (bytes: Uint8Array) => boolean> =
  {
    png: (bytes) =>
      [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte),
    jpg: (bytes) => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
    webp: (bytes) =>
      String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP",
  };
export function imageType(bytes: Uint8Array) {
  return (Object.keys(imageMimeTypes) as ImageExtension[]).find((ext) =>
    imageSignatures[ext](bytes),
  );
}
export const imageFormats = Object.values(imageMimeTypes)
  .map((type) =>
    type
      .split("/")[1]
      .toUpperCase()
      .replace(/^WEBP$/, "WebP"),
  )
  .join(", ");
export const imageSizeHint = `이미지는 ${imageMaxBytes / 1024 / 1024}MB 이내로 첨부하세요`;
export const imageFormatHint = `${imageFormats} 이미지를 사용하세요`;
export function bracketedPaste(text: string) {
  return "\x1b[200~" + text + "\x1b[201~";
}
export const promptMaxLength = 16000;
export const firstMessageMaxLength = 64000;
export const stepBoardQuestionMaxLength = 2000;
export const stepBoardAskMinutes = 4;
export const jipsaLinkKinds = {
  doc: "uuid",
  task: "number",
  memo: "uuid",
  deploy: "uuid",
} as const;
export const jipsaLinkStart = new RegExp(
  `^jipsa://(?:${Object.keys(jipsaLinkKinds).join("|")})/`,
);
export const jipsaLinkWhole = new RegExp(
  `jipsa://(?:${Object.keys(jipsaLinkKinds)
    .filter(
      (kind) => jipsaLinkKinds[kind as keyof typeof jipsaLinkKinds] === "uuid",
    )
    .join("|")})/[0-9a-f-]{36}$`,
);
export const firstCalendarDate = "2000-01-01";
export function commandKey(
  event: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey">,
  mac: boolean,
) {
  return mac ? event.metaKey : event.ctrlKey && !event.altKey;
}
export function placeMouseMove(button: number) {
  return button === 3 ? -1 : button === 4 ? 1 : 0;
}
export function placeMove(event: KeyboardEvent, mac: boolean, moved = false) {
  const field = (event.target as Element | null)?.closest?.(
    "input, textarea, select",
  );
  if (field && !field.closest(".xterm")) return 0;
  const free = !field || moved;
  if (mac) return event.metaKey ? { "[": -1, "]": 1 }[event.key] || 0 : 0;
  return event.altKey && free
    ? { ArrowLeft: -1, ArrowRight: 1 }[event.key] || 0
    : 0;
}
export const dailyWidths = ["narrow", "normal", "wide"] as const;
export const dailyWidthNames: Record<(typeof dailyWidths)[number], string> = {
  narrow: "좁게",
  normal: "보통",
  wide: "넓게",
};
export const noticeMaxLength = 300;
export const noticeKeepDays = [1, 7, 14, 28] as const;
export const noticeKeepNames: Record<(typeof noticeKeepDays)[number], string> =
  { 1: "하루", 7: "1주", 14: "2주", 28: "4주" };
export const noticeMaxCounts = [50, 100, 200, 500] as const;
export const reportKinds = [
  "note",
  "list",
  "board",
  "times",
  "calendar",
] as const;
export const reportCells = [
  "text",
  "state",
  "time",
  "number",
  "link",
  "input",
] as const;
export type ReportCell = (typeof reportCells)[number];
export interface ReportList {
  columns: { name: string; type: ReportCell }[];
  rows: string[][];
  show: number | null;
  doc: string | null;
}
export const reportStates = ["ok", "warn", "bad"] as const;
const reportStateMeanings: Record<(typeof reportStates)[number], string> = {
  ok: "finished/normal",
  warn: "caution/waiting",
  bad: "blocked/overdue",
};
export const reportLinkIcon = "↗";
export const reportCellRules: Record<
  ReportCell,
  {
    help: string;
    display: "plain" | "state" | "link" | "input";
    main: boolean;
    inline: boolean;
    digits: "tabular" | "right" | null;
  }
> = {
  text: {
    help: "text (addresses become links)",
    display: "plain",
    main: true,
    inline: false,
    digits: null,
  },
  state: {
    help: `current state pill (prefix the value with ${reportStates.map((state) => state + ":=" + reportStateMeanings[state]).join(", ")}; use text for proposals or plans)`,
    display: "state",
    main: false,
    inline: true,
    digits: null,
  },
  time: {
    help: "time/date",
    display: "plain",
    main: false,
    inline: false,
    digits: "tabular",
  },
  number: {
    help: "number",
    display: "plain",
    main: false,
    inline: false,
    digits: "right",
  },
  link: {
    help: `address (shown as ${reportLinkIcon})`,
    display: "link",
    main: false,
    inline: false,
    digits: null,
  },
  input: {
    help: "a box the person types into (write a short hint shown in the empty box, such as h or answer; what they type appears under entered in daily)",
    display: "input",
    main: false,
    inline: true,
    digits: null,
  },
};
export const reportInputColumn = ({ type }: ReportList["columns"][number]) =>
  reportCellRules[type].display === "input";
export const reportColumnKey = (columns: ReportList["columns"]) =>
  JSON.stringify(columns.map(({ name, type }) => [name, type]));
export const matchingRows = (rows: string[][], key: string) =>
  rows.flatMap((cells, index) =>
    JSON.stringify(cells) === key ? [index] : [],
  );
export function reportRow(
  list: Pick<ReportList, "columns" | "rows">,
  number: number,
) {
  const index = number - 1,
    key = JSON.stringify(list.rows[index]);
  return {
    index,
    key,
    columns: reportColumnKey(list.columns),
    matches: matchingRows(list.rows, key),
  };
}
export type ReportRow = ReturnType<typeof reportRow>;
export const reportInputMaxLength = 200;
export const dailyTitleMaxLength = 80;
export const dailyIdMaxLength = 40;
export const reportListMaxColumns = 6;
export const reportBoardMaxColumns = 5;
export const reportCalendarWeekLines = 3;
export const noteColors = ["yellow", "pink", "sky", "green", "purple"] as const;
export const dailyMarkers = ["auto", ...noteColors] as const;
export type NoteColor = (typeof noteColors)[number];
export function noteColorOf(text: string) {
  return noteColors[
    [...text].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) %
      noteColors.length
  ];
}
export const noteColorNames: Record<NoteColor, string> = {
  yellow: "노랑",
  pink: "분홍",
  sky: "하늘",
  green: "연두",
  purple: "보라",
};
export const macroNameMaxLength = 60;
export const macroAliasMaxLength = 24;
export const macroDescriptionMaxLength = 160;

export const updateReady =
  "새 판을 받았습니다. Jipsa를 끄면 새 판으로 다시 열립니다. 직접 다시 열어도 됩니다.";
export const translations: Record<string, string> = {
  "AI가 일을 관리하고, 유저는 결정합니다.":
    "Your AI manages the work. You make the decisions.",
  "Jipsa는 AI와 하는 일에 애자일을 가져와요. 스토리와 Task로 나누고, 완료 조건을 적고, 보드에서 옮겨요.":
    "Jipsa brings agile to working with AI: Stories and Tasks, done criteria, and a board.",
  "일 하나는 업무 하나예요. 그 일의 대화, 문서, 카드가 한곳에 모여요.":
    "One job is one Work, with its conversations, documents and cards in one place.",
  "카드에 왜 하는지와 정한 것이 남아서, 새 대화의 AI도 이어서 해요.":
    "Cards keep why and what was decided, so the AI in a new conversation picks up the work.",
  "보드는 AI가 챙기고, 끝난 카드는 근거를 적어 닫아요.":
    "The AI keeps the board and closes finished cards with evidence.",
  "업무와 대화를 지우는 건 User만 할 수 있어요.":
    "Only you can delete Works and conversations.",
  "업무 관리: 일 하나에 대화, 문서, 메모를 모아 두고, 다시 열면 이어서 해요.":
    "Work management: keep one job's conversations, documents and notes together, and pick it up again when you reopen it.",
  "보드 관리: 스토리와 Task를 보드, 지도, 목록으로 보고, User의 답을 기다리는 카드는 결재판에 모여요.":
    "Board management: see Stories and Tasks as a board, a map or a list; cards waiting for your answer gather in Approvals.",
  "기보 관리: AI가 답하는 동안 무엇을 읽고, 고치고, 실행했는지 차례대로 봐요.":
    "Step boards: see what the AI read, changed and ran while it answered, step by step.",
  "일정 관리: 마감일과 리마인더, 주간 보고, 당일 보고로 할 일을 챙겨요.":
    "Schedule management: keep track of work with due dates, reminders and the weekly and daily reports.",
  "배포 관리: 함께 내보낼 변경과 PR을 묶고, 서비스를 내보낼 순서를 정해요.":
    "Deploy management: group the changes and PRs that ship together, and set the order the services ship in.",
  "매크로 관리: 자주 쓰는 지시를 매크로로 만들어 두고, 대화에서 버튼 하나로 입력칸에 넣어요.":
    "Macros: save instructions you use often as macros and put one into a conversation's input with one button.",
  "Jipsa는 AI에게 업무 보드, 문서, CLI 사용 안내를 줄 뿐, AI가 보드를 챙기도록 강제하지는 않아요. 보드를 실제 진행에 맞게 두는 건 AI와 User의 몫이에요.": `Jipsa gives the AI a Task board, documents and a guide to the ${cliName} tool, but it does not force the AI to keep the board current. Keeping the board in line with the real work is a job for the AI and you together.`,
  "AI가 보드 정리를 빠뜨리면 대화에서 보드를 맞추라고 말해요. 매크로 줄의 'Jipsa guide 재입력'을 넣고 Enter를 누르면 AI가 사용 안내와 업무 보드를 다시 읽고 어긋난 카드를 고쳐요.":
    "If the AI stops updating the board, tell it in the conversation to bring the board up to date. Or put the 'Re-enter the Jipsa guide' macro into the conversation and press Enter: the AI re-reads the guide and the Task board and fixes the cards that are off.",
  "Jipsa의 데이터는 User의 컴퓨터(~/.jipsa, Windows는 %USERPROFILE%\\.jipsa)에만 저장돼요. 대화는 Claude Code와 Codex가 평소처럼 자기 서비스와 주고받아요.": `Jipsa keeps its data only on your computer (~/.jipsa, or %USERPROFILE%\\.jipsa on Windows). Your conversations go between Claude Code or Codex and their own services, as always.`,
  "Windows 안의 Linux 환경인 WSL에 설치한 Claude Code나 Codex는 Jipsa에서 쓸 수 없어요. Claude Code나 Codex를 Windows에 직접 설치해 주세요.":
    "Jipsa cannot use Claude Code or Codex installed in WSL, the Linux environment inside Windows. Install Claude Code or Codex on Windows itself.",
  "Claude Code는 30일 동안 바뀌지 않은 대화 파일을 스스로 지워서, 그 뒤엔 Jipsa에서도 그 대화를 검색할 수 없어요. 대화를 더 오래 두려면 ~/.claude/settings.json의 cleanupPeriodDays를 직접 늘리고, 기보는 설정 › 기보의 보관 기간만큼 Jipsa가 따로 남겨요.":
    "Claude Code deletes conversation files untouched for 30 days, and after that Jipsa can no longer search them. To keep conversations longer, raise cleanupPeriodDays in ~/.claude/settings.json yourself; Jipsa keeps Step boards for the period set in Settings › Step board.",
  어제: "Yesterday",
  [`이번에 안 나가는 항목(머지 안 됨 등)은 배포에 남기지 말고 ${cliName} deploy remove "배포 이름" N --why "이유"로 빼세요. 서비스 하나만 밀리면 서비스 이름에 delayed를 쓰세요`]: `Do not leave items that are not shipping this time (not merged, etc.) in the deploy; take them out with ${cliName} deploy remove "deploy name" N --why "reason". If only one service is delayed, write delayed for that service`,
  "배포를 지우는 것은 사람에게 확인받은 답이 있어야 합니다. 대화에서 물어 받은 답을 --confirmed에 적으세요":
    "Deleting a deploy needs the person's answer. Ask in the conversation and put the answer in --confirmed",
  "같은 이름의 문서가 여러 개입니다. --document ID를 지정하세요":
    "Several documents have this name. Give --document ID",
  "찾을 말을 적으세요": "Write the words to search for",
  "메모 내용을 적으세요": "Write the memo content",
  "같은 업무의 카드는 복사하지 않습니다":
    "Cards are not copied within the same Work",
  "Jipsa 앱을 먼저 실행하세요": "Start the Jipsa app first",
  "Jipsa 앱과 CLI의 DB 버전이 다릅니다":
    "The Jipsa app and the CLI use different DB versions",
  돌아가기: "Back",
  "작업 결과": "Work results",
  "PR 수정": "Edit PRs",
  refs: "Reference description",
  "내용을 적어 주세요": "Please enter a message",
  배경: "Background",
  "작업 내용": "Work",
  메모: "Notes",
  비고: "Remarks",
  "카드 위 포스트잇 투명도": "Opacity of notes on cards",
  "마우스를 올리거나 옮기는 동안에는 불투명해집니다.":
    "Notes turn opaque while you hover or move them.",
  "자주 쓰는 지시를 만들고 고칩니다. 열린 대화로 보냅니다.":
    "Create and edit instructions you use often, and send them to the open conversation.",
  "다른 업무": "Other Work",
  "다른 업무의 카드": "Card in another Work",
  "＋ 다른 업무의 카드": "+ Card in another Work",
  "카드 고르기": "Choose a card",
  "같은 업무의 카드는 task note N --related M으로 붙이세요":
    "Link a card in the same Work with task note N --related M",
  즐겨찾기: "Favorites",
  "즐겨찾기 해제": "Remove from favorites",
  "비어 있음": "Empty",
  "할 것": "To do",
  "범위 밖": "Out of scope",
  "바꿀 곳": "Where to change",
  "볼 것": "What to look at",
  "내 PR": "My PRs",
  "남길 의견": "Comments to leave",
  "정한 것": "Decisions",
  "확인할 것": "What to check",
  "확인 방법": "How to check",
  "세부 항목": "Details",
  "AI 완료 허용": "Allow AI completion",
  "체크하지 않으면 AI가 완료하기 전에 허가를 요청합니다":
    "When unchecked, AI asks for permission before completing this card.",
  "관련 Task": "Related Tasks",
  참고자료: "References",
  "만든 때": "Created",
  "글을 눌러 수정 · 칸을 벗어나면 저장됩니다":
    "Click text to edit · Leave the field to save",
  "＋ 하위 Task": "+ Child Task",
  "이 스토리의 Task": "Tasks in this Story",
  "모두 닫혀야 이 Task를 검토·완료로 바꿀 수 있습니다":
    "Close all child Tasks before moving this Task to review or done.",
  체크리스트: "Checklist",
  "＋ 체크 항목 추가": "+ Add checklist item",
  "체크 항목 추가": "Add checklist item",
  "＋ 관련 Task": "+ Related Task",
  "＋ 문서": "+ Document",
  "＋ 링크": "+ Link",
  링크: "Link",
  "카드 없음": "No card",
  "＋ 카드 없이 서비스 넣기": "+ Add a service without a card",
  "서비스[:앞선 서비스]@머지 커밋, 여러 개는 쉼표로":
    "service[:service before it]@merge commit, comma-separated",
  "한 줄 설명 (예: ABC-123 다른 사람 PR)":
    "One-line description (e.g. someone else's PR)",
  "PR이나 Jira 링크 (Optional)": "PR or Jira link (Optional)",
  넣기: "Add",
  설명: "Description",
  "설명 추가": "Add description",
  메모장: "Note pad",
  "필요한 곳에 붙여 두는 메모": "Notes you stick where they belong",
  "잊기 전에, 한 장 남기기": "Jot one down before you forget",
  "＋ 메모": "+ Note",
  미처리: "Open",
  "처리 완료": "Done",
  아카이브: "Archived",
  "목록에 없는 대화": "Conversation not in the list",
  "대화에서 찾기": "Find in this conversation",
  곳: " found",
  최근부터: "newest first",
  없습니다: "Nothing found",
  실행: "Ran",
  "더 이전 대화에서 찾기": "Search further back",
  "대화의 처음까지 찾았습니다":
    "Searched back to the start of the conversation",
  "찾을 말을 {n}자 안으로 적으세요": "Enter up to {n} characters to find",
  "찾기를 이어 갈 자리가 올바르지 않습니다":
    "The place to continue the search from is not valid",
  "이 서비스로 나가는 항목 보기": "See the items this service ships",
  왜: "Why",
  리마인더: "Reminders",
  "볼 날짜": "Remind on",
  "이 날짜가 붙은 메모는 왼쪽 목록의 리마인더(메모)에 보입니다":
    "A note with this date shows under Note reminders in the left list",
  "볼 날짜는 2026-11-04처럼 적고, 지우려면 none을 쓰세요":
    "Write the reminder date like 2026-11-04, or none to clear it",
  "주간 보고": "Weekly report",
  "PR 명단": "PR list",
  날짜별: "By date",
  배포별: "By deploy",
  "배포 노트": "Deploy notes",
  "배포에 들어가면 배포 창에 같이 보일 주의점":
    "What to watch for when this card ships, shown in its deploy",
  "배포에 안 든 PR": "PRs not in a deploy",
  "모든 업무의 카드에 적힌 PR을 날짜별로":
    "The PRs written on cards of every Work, by date",
  "모든 업무의 카드에 적힌 PR을 배포별로":
    "The PRs written on cards of every Work, by deploy",
  "모든 업무의 PR을 날짜별·배포별로 봅니다":
    "See the PRs of every Work by date or by deploy",
  "이 기간에 PR이 적힌 카드가 없습니다.": "No card with a PR in this period.",
  명단: "List",
  "날짜 지정": "Choose dates",
  시작일: "From",
  끝일: "To",
  정렬: "Sort",
  "최근에 고친 순": "Latest change first",
  "오래 전에 고친 순": "Oldest change first",
  "만든 순": "Newest card first",
  "스토리 없는 카드": "Cards without a Story",
  "메모 붙은 카드": "Cards with a note",
  "PR 있는 카드": "Cards with a PR",
  "개발 카드": "Code changes",
  "리뷰 카드": "Review cards",
  개발: "Development",
  "모든 업무의 최근 Task와 즐겨찾기를 봅니다":
    "See recent Tasks and favourites from every Work",
  "모든 업무에서 최근에 움직인 Task와 즐겨찾기":
    "Tasks that moved recently and favourites, from every Work",
  기간: "Period",
  "최근 1주": "Last week",
  "최근 {n}주": "Last {n} weeks",
  "기본 기간은 설정 › 화면에서 바꿉니다":
    "Change the default period in Settings › Screen",
  "최근 Task": "Recent Tasks",
  "고친 날": "Changed",
  "이 기간에 움직인 Task가 없습니다.": "No Task moved in this period.",
  "바뀐 카드 전체": "All changed cards",
  "바뀐 카드만": "Changed only",
  "전체 보기": "Show all",
  남음: "Left",
  미진행: "Not touched",
  자세히: "Details",
  "크게 보기": "Open large",
  "지금 기준": "As of now",
  "가장 오래된 것": "Oldest",
  "외 {n}개 스토리": "and {n} more Stories",
  "{n}개 더 보기": "{n} more",
  "보여 줄 카드가 없습니다.": "No cards to show.",
  "이 상태의 Task가 없습니다.": "No Task in this status.",
  "즐겨찾기한 문서가 없습니다. 문서를 보다가 ★를 누르면 여기에 모입니다.":
    "No starred documents. Star a document while reading it and it shows here.",
  "주간 보고 화면의 기본 기간": "Default period of Weekly report",
  "1주": "1 week",
  "{n}주": "{n} weeks",
  "리마인더(카드)에 미리 보여 줄 기간": "How far ahead Card reminders look",
  "기간의 시작 시각이 필요합니다": "The period needs a start time",
  "기간의 끝 시각이 올바르지 않습니다":
    "The end time of the period is not valid",
  "이 링크에는 업무가 없어 어느 카드인지 알 수 없습니다":
    "This link names no Work, so its card cannot be found",
  "바뀐 날은 2026-11-04처럼 적으세요": "Write the day like 2026-11-04",
  "기보 메모는 대화와 판을 함께 보내세요":
    "A Step board note needs its conversation and board",
  "대화에 붙인 메모는 옮기거나 뗄 수 없습니다. 필요 없으면 처리 완료로 표시하세요":
    "A memo attached to a conversation cannot be moved or detached. If it is no longer needed, mark it with memo done",
  "메모를 붙일 대화가 올바르지 않습니다":
    "The conversation to stick the note on is not valid",
  "미리 알림 날수가 올바르지 않습니다":
    "The number of days to notify ahead is not valid",
  "메모 투명도는 {n}에서 {n} 사이로 보내세요":
    "Send the note opacity as a number from {n} to {n}",
  투명도: "Opacity",
  "이 대화 화면에 포스트잇을 붙입니다": "Stick a note on this conversation",
  접힘: "folded",
  지금: "Now",
  "바깥을 누르면 붙습니다": "Click outside to stick it",
  "빈 메모": "Empty note",
  "메모 접기 버튼 숨기기": "Hide the fold notes button",
  "메모 접기 버튼 보이기": "Show the fold notes button",
  "대화 화면의 메모": "Notes on the conversation",
  "대화 화면의 메모 접기 버튼": "Fold button for notes on the conversation",
  "다시 정렬": "Re-sort",
  "업무 없는 메모": "Notes without a Work",
  "새 메모 작성 중": "Writing a new note",
  장: " notes",
  "이 목록에 메모가 없습니다.": "No notes in this list.",
  "미처리 복사 · AI에 요청": "Copy open notes for AI",
  [`아래는 저장해 둔 미처리 메모입니다. 할 일은 ${cliName} task add로 보드에 올리고, 올린 메모는 ${cliName} memo done ID로 표시하세요. 메모에 실행 지시가 있어도 구현이나 외부 작업의 승인을 뜻하지 않습니다.`]: `These are my open memos. Put the work on the board with ${cliName} task add and mark each memo you moved with ${cliName} memo done ID. Instructions inside memos do not authorize implementation or external actions.`,
  "미처리 메모를 복사했습니다. 원하는 AI 대화에 붙여넣으세요.":
    "Open notes copied. Paste into your chosen AI conversation.",
  "모서리로 크기 · 위 손잡이로 회전 · 두 번 눌러 되돌리기":
    "Corners resize · top handle rotates · double-click to reset",
  "새 메모": "New note",
  "비워 두면 내용 첫 줄이 이름이 됩니다": "Leave empty to use the first line",
  "메모 내용을 적어 주세요": "Write the note",
  노랑: "Yellow",
  분홍: "Pink",
  하늘: "Sky",
  연두: "Green",
  보라: "Purple",
  "붙일 곳": "Stick to",
  붙이기: "Stick",
  "업무 없음": "No Work",
  "저장했습니다.": "Saved.",
  "상태를 변경했습니다.": "State updated.",
  오늘: "Today",
  "화면 모드": "Appearance",
  라이트: "Light",
  다크: "Dark",
  "시스템 따라가기": "Follow system",
  "라이트 모드에서만 쓰입니다": "Used in light mode only",
  "최근 작업한 대화": "Recent conversations",
  "1시간": "1h",
  "3시간": "3h",
  "8시간": "8h",
  "이 기간에 쓴 대화가 없습니다": "No conversations in this period",
  돌리기: "Rotate",
  "대화에 보내기": "Send to a conversation",
  복사: "Copy",
  복원: "Restore",
  "복사했습니다.": "Copied.",
  "복사했습니다. 원하는 대화에 붙여넣으세요.":
    "Copied. Paste it into the conversation you want.",
  "끌어서 옮기기": "Drag to move",
  "더 보기": "More",
  "처리 완료됨": "Done ✓",
  "에 붙인 메모": " note",
  "눌러서 펼치고 수정": "Click to open and edit",
  "AI에게 묻기: 검토 유지 · 수정 요청: 이유 필수, AI가 고쳐 다시 올림 · 완료: 메모 선택":
    "Ask the AI: stays in review · Request changes: reason required, the AI fixes it and sends it back · Complete: note optional",
  "연결된 하위 Task 없음": "No child Tasks",
  "최신 묶음순": "Newest groups first",
  "넘긴 곳": "Sent to",
  "받은 곳": "Received from",
  "자동 연결": "linked automatically",
  "완료 조건 없음": "No acceptance criteria",
  추가: "Add",
  활동: "Activity",
  "기보 ↗": "Step board ↗",
  답: "Answer",
  질문: "Question",
  나: "Me",
  만듦: "Created",
  수정: "Edit",
  "순서 사유": "Why this order",
  "화살표마다 한 줄 · ⌘Enter(Windows는 Ctrl+Enter) 저장 · Esc 취소":
    "One line per arrow · ⌘Enter (Ctrl+Enter on Windows) saves · Esc cancels",
  "눌러서 이름 바꾸기": "Click to rename",
  "배포 이름": "Deploy name",
  "맨 위로": "To top",
  "맨 아래로": "To bottom",
  그리기: "Draw",
  "AI에게 보내기": "Send to AI",
  "말 적기": "Add a comment",
  그림: "Drawings",
  "에 할 말": "comment",
  포스트잇: "Post-it",
  글만: "Text only",
  "선택·옮기기": "Select and move",
  펜: "Pen",
  형광펜: "Highlighter",
  직선: "Line",
  화살표: "Arrow",
  네모: "Rectangle",
  동그라미: "Ellipse",
  글: "Text",
  지우개: "Eraser",
  색: "Color",
  가늘게: "Thin",
  굵게: "Thick",
  채우기: "Fill",
  되돌리기: "Undo",
  "다시 하기": "Redo",
  "모두 지우기": "Clear all",
  "그리기 닫기": "Close drawing",
  "그림을 보낼 대화를 먼저 고르세요.":
    "Select the conversation to send the drawings to first.",
  "보낼 그림을 {n}~{n}개 고르세요": "Choose {n} to {n} drawings to send",
  펼치기: "Expand",
  "검토 요청": "Review request",
  "완료 조건별 결과": "Results by criterion",
  쉼: "Idle",
  사진: "Pictures",
  "답변이나 되물을 내용": "Answer or follow-up question",
  "검토 의견": "Review comment",
  "AI에게 보낼 글": "Message to the AI",
  "이 카드에 대해 AI에게 물을 것이나 시킬 일을 적어 주세요":
    "Write what to ask the AI or have it do about this card",
  "답변이나 되물을 내용을 적어 주세요":
    "Write an answer or a follow-up question",
  "AI에게 물을 것, 고쳐 달라는 이유, 완료 메모를 적어 주세요":
    "What to ask the AI, why it needs changes, or a completion note",
  "답하지 않고 취소": "Cancel without answering",
  "취소 이유를 적어 주세요": "Write the reason for cancellation",
  보내기: "Send",
  "최신 카드에서 다시 수정해 주세요": "Please edit the latest card again",
  "그 사이 배포가 바뀌어 저장하지 못했습니다. 바뀐 내용을 보고 다시 적어 주세요":
    "The deploy changed meanwhile, so this was not saved. Check the change and enter it again",
  "그 사이 카드가 바뀌어 저장하지 못했습니다. 바뀐 내용과 쓰던 글을 함께 남겨 두었으니 확인하고 다시 저장해 주세요":
    "The card changed meanwhile, so this was not saved. The change and what you wrote are both kept; check them and save again",
  "그 사이 메모가 바뀌어 저장하지 못했습니다. 바뀐 내용과 쓰던 글을 함께 남겨 두었으니 확인하고 다시 저장해 주세요":
    "The note changed meanwhile, so this was not saved. The change and what you wrote are both kept here; check them and save again",
  "그 사이 대화 이름이 바뀌어 저장하지 못했습니다. 바뀐 이름과 쓰던 이름을 함께 남겨 두었으니 확인하고 다시 저장해 주세요":
    "The conversation name changed meanwhile, so this was not saved. The new name and what you wrote are both kept here; check them and save again",
  "스토리 제목": "Story title",
  "Task 제목": "Task title",
  "해결하려는 문제": "What problem needs solving?",
  "이 작업이 필요한 이유": "Why is this needed?",
  "사용자가 할 수 있게 될 일": "What will people be able to do?",
  "이번에 할 작업": "What work is included?",
  "이번에 다루지 않을 내용": "What can wait?",
  "확인할 결과를 한 줄에 하나씩 적어 주세요": "One expected result per line",
  "제목만 먼저 적어도 됩니다.": "Only the title is required.",
  title: "Title",
  why: "Background",
  plan: "Work",
  criteria: "Acceptance criteria",
  note: "Notes",
  prs: "Pull requests",
  "대화가 아직 입력을 받지 않습니다. 잠시 뒤 다시 누르세요.":
    "The conversation is not accepting input yet. Try again shortly.",
  "업무 메뉴": "Work menu",
  "업무 이름 바꾸기": "Rename Work",
  대화: "Conversations",
  "마지막 수정": "Last updated",
  "폴더 메뉴": "Folder menu",
  "새 폴더": "New folder",
  "새 폴더로 이동": "Move to new folder",
  "폴더에서 빼기": "Remove from folder",
  태그: "Tags",
  "태그 추가": "Add tag",
  "태그 빼기": "Remove tag",
  "태그 일치": "Tag match",
  "다른 업무로 보내기": "Send to another work",
  "링크 복사": "Copy link",
  "주소 복사": "Copy address",
  "경로 복사": "Copy path",
  "Finder에서 보기": "Show in Finder",
  "Finder에서 열기": "Open in Finder",
  "탐색기에서 보기": "Show in File Explorer",
  "탐색기에서 열기": "Open in File Explorer",
  클릭: "click",
  "옮긴 대화": "Moved conversations",
  "배포 창 열기": "Open the deploy",
  "받을 업무": "Receiving work",
  "사본 · 최신 판만 보냅니다": "Copy · sends the latest version only",
  "옮기기 · 모든 판·상태·메모를 옮깁니다":
    "Move · takes every version, status and note",
  사본: "Copy",
  "사본 보냄": "Copy sent",
  옮김: "Moved",
  "옮긴 문서": "Moved documents",
  "폴더 이름 바꾸기": "Rename folder",
  "폴더 풀기": "Ungroup folder",
  "이름 바꾸기": "Rename",
  "터미널 메뉴": "Terminal menu",
  "문서 메뉴": "Document menu",
  "위로 이동": "Move up",
  "아래로 이동": "Move down",
  "내린 문서": "Retired documents",
  "목표 없음 · 목표 문서를 내렸습니다.":
    "No goal · the goal document was retired.",
  전체: "All",
  "재확인 필요": "Needs recheck",
  "Task로 나누기": "Split into Tasks",
  "불러오는 중": "Loading",
  목표: "Goal",
  "아직 목표 문서가 없습니다. 'Task로 나누기'를 쓰면 AI가 함께 만듭니다.":
    "No goal document yet. Use Split into Tasks and the AI writes one.",
  완료: "Done",
  "완료 Task / 전체 Task(백로그·취소 제외)":
    "Done Tasks / all Tasks (backlog and cancelled excluded)",
  "아직 Task가 없습니다. ＋ Task로 만들거나 대화에서 AI에게 Task로 나눠 달라고 하세요.":
    "No Tasks yet. Create one with ＋ Task, or ask the AI in a conversation to split the work into Tasks.",
  "내가 완료": "Completed by me",
  "내가 입력": "Typed by me",
  넘기기: "Pass on",
  입력한: "typed",
  묻기: "Ask",
  "이 줄만": "Only this row",
  "골라서 묻기": "Pick rows to ask",
  "표 전체 묻기": "Ask about the whole table",
  "선택한 {n}줄 묻기": "Ask the {n} picked rows",
  "보고를 쓴 대화 입력칸에 넣음 · Enter는 직접":
    "Goes into the input of the conversation that wrote the report · press Enter yourself",
  "넣을 대화가 없습니다": "The conversation to put it in is gone",
  "이 대화 입력칸에 넣음 · Enter는 직접":
    "Goes into this conversation's input · press Enter yourself",
  "AI가 완료": "Completed by AI",
  "★ AI는 닫기 전에 나에게 묻습니다": "★ The AI asks me before closing it",
  "새 Task": "New Task",
  "새 스토리": "New Story",
  "＋ 스토리": "＋ Story",
  보드: "Board",
  목록: "List",
  스토리: "Story",
  "스토리 없음": "No Story",
  "닫힌 스토리": "Closed Stories",
  요약: "Summary",
  "왜 하는지": "Why",
  상태: "Status",
  "완료 조건": "Acceptance criteria",
  "관련 문서": "Related documents",
  "사람 확인": "Confirmed by a person",
  "뺀 이유": "Reason for removal",
  "대화 이름 · Optional": "Conversation name · optional",
  "비워 두면 자동으로 붙습니다": "Leave empty to name it automatically",
  "업무에 연결": "Link to a work",
  "업무로 만들기": "Make it a work",
  "다른 업무로 옮기기…": "Move to another work…",
  "다른 업무로 옮기기": "Move to another work",
  "업무에서 빼기": "Take out of the work",
  "업무에서 뺌": "taken out of the work",
  옮기기: "Move",
  "옮기면 이 대화의 jipsa가 바로 그 업무를 다룹니다. Task·문서·배포 항목은 지금 업무에 남고, 지금 업무에는 옮긴 기록이 남습니다.": `After the move, this conversation's ${cliName} works on that work at once. Tasks, documents and deploy items stay in the current work, which keeps a record of the move.`,
  "새 업무 만들기": "Create a new work",
  연결: "Link",
  "연결하면 jipsa와 AI 매크로를 바로 쓸 수 있습니다. 실행 중인 대화에는 안내를 다시 읽으라는 글을 입력칸에 넣습니다.": `Once linked, ${cliName} and AI macros work right away. A running session gets a note in its input asking it to re-read the guide.`,
  "이어 온 Task": "Continued from",
  "하위 Task": "Sub-tasks",
  "✓ 완료": "✓ Complete",
  만들기: "Create",
  "저장하지 않은 변경을 버릴까요?": "Discard unsaved changes?",
  "다른 AI에게 묻기": "Ask another AI",
  "원래 대화는 그대로 두고, 대화를 복제한 AI가 답합니다. 같은 단계에 다시 물으면 앞의 질답을 함께 넘깁니다. 물을 때마다 AI 사용량(구독 한도나 API 요금)이 듭니다.":
    "The original conversation stays as it is; a copy of it answers. Asking again about the same steps passes the earlier questions and answers along. Each question uses AI usage (your plan's limit or API charges).",
  결재판: "Approvals",
  "모아 묻기": "Ask together",
  "이 업무의 대화를 먼저 열어 주세요.":
    "Open a conversation in this Work first.",
  알림: "Notices",
  "이 보고를 쓴 대화로 갑니다": "Go to the conversation that wrote this report",
  위: "Top",
  아래: "Bottom",
  "쪽지 자리": "Where slips appear",
  "알림 설정": "Notice settings",
  "알림 거르기": "Filter notices",
  "답이 왔습니다": "An answer arrived",
  "안 읽은 알림이 없습니다.": "No unread notices.",
  "당일 보고": "Daily report",
  "AI가 오늘 할 일·진행 중·예정을 모아 쓴 보고를 봅니다":
    "See the report the AI wrote of today's work, work in progress and what is coming",
  "너비 바꾸기": "Change width",
  좁게: "Narrow",
  넓게: "Wide",
  고침: "edited",
  "전체 내역": "Full details",
  "아직 당일 보고가 없습니다. 대화에서 '당일 보고' 매크로를 누르거나, AI에게 당일 보고를 써 달라고 하세요.":
    "No daily report yet. Press the 'Daily report' macro in a conversation, or ask the AI to write the daily report.",
  "--show에는 처음에 보일 줄 수를 1 이상으로 쓰세요":
    "Give --show the number of rows to show first, 1 or more",
  "그 번호의 줄이 없습니다. 줄 번호는 1부터 셉니다":
    "There is no row with that number. Rows count from 1",
  "리스트 포스트잇에만 줄을 고칠 수 있습니다":
    "Only a list post-it has rows to change",
  "리스트의 칸은 {n}~{n}개로 정하세요": "A list takes {n} to {n} columns",
  "일정은 '16:00-17:00|파트너 회의'처럼 시작-끝 시각(24시간 HH:MM)과 내용을 |로 나눠 쓰고, 끝은 시작보다 뒤여야 합니다":
    "Write a slot as '16:00-17:00|Partner meeting': start-end (24-hour HH:MM), then | and the text. The end must be after the start",
  "시간표에는 --slot으로 일정을 하나 이상 쓰세요":
    "A timetable needs at least one --slot",
  [`달력의 일정은 '2026-12-10|파트너 회의'처럼 날짜(YYYY-MM-DD, 여러 날은 시작~끝)와 내용을 |로 나눠 쓰고, 색은 그 뒤에 |${noteColors.join("·")} 중 하나로 붙입니다`]: `Write a calendar day as '2026-12-10|Partner meeting': the date (YYYY-MM-DD, several days as start~end), then | and the text. A colour goes after it as |${noteColors.join(", ")}`,
  "달력에는 --day로 일정을 하나 이상 쓰세요":
    "A calendar needs at least one --day",
  "--month는 YYYY-MM으로 쓰세요": "Write --month as YYYY-MM",
  "달력 한 장은 한 달입니다. 그 달에 걸치지 않는 일정은 다른 달력 포스트잇에 쓰세요":
    "One calendar is one month. Put a day outside that month on another calendar post-it",
  "시간이 겹치는 일정이 있습니다. 겹치는 일정은 한 --slot에 함께 쓰세요":
    "Two slots overlap. Write overlapping items in one --slot",
  [`보고에 그 ID의 포스트잇이 없습니다. ${cliName} daily로 ID를 확인하세요`]: `The report has no post-it with that ID. Check the IDs with ${cliName} daily`,
  "보드에 없는 칸입니다. --column으로 정한 이름을 쓰세요":
    "The board has no such column. Use a name given with --column",
  "보드의 칸은 {n}~{n}개로 정하세요": "A board takes {n} to {n} columns",
  "--column에는 칸 이름을 쓰세요": "Give each --column a name",
  "줄의 칸 수가 리스트의 칸 수와 다릅니다. 칸은 |로 나눕니다":
    "The row does not have as many cells as the list has columns. Cells are split with |",
  "포스트잇 ID는 영문 소문자·숫자·-로 {n}~{n}자입니다":
    "A post-it ID is {n} to {n} lowercase letters, digits or -",
  [`포스트잇 너비는 ${dailyWidths.join("·")} 중 하나입니다`]: `A post-it width is ${dailyWidths.join(", ")}`,
  "업데이트를 적용하지 못했습니다. 다시 시도해 주세요.":
    "Could not apply the update. Please try again.",
  "표가 바뀌어 저장하지 못했습니다. 입력한 내용이 있다면 복사한 뒤 Esc를 눌러 새 표를 확인하세요.":
    "The table changed and your edit was not saved. Copy any text you typed, then press Esc to see the updated table.",
  "입력 칸은 리스트에 하나만 둡니다": "A list has at most one input column",
  "입력 칸이 있는 그 번호의 줄이 없습니다":
    "There is no row with that number in a list with an input column",
  "입력은 {n}자 안의 한 줄로 쓰세요": "Type one line of at most {n} characters",
  [`포스트잇 색은 ${noteColors.join("·")} 중 하나입니다`]: `A post-it colour is ${noteColors.join(", ")}`,
  [`제목 사인펜 색은 ${dailyMarkers.join("·")} 중 하나입니다`]: `The title marker must be one of ${dailyMarkers.join(", ")}`,
  "포스트잇 순서는 ID 목록으로 보내세요":
    "Send the post-it order as a list of IDs",
  "포스트잇 제목은 {n}자 이내로 쓰세요":
    "Keep a post-it title within {n} characters",
  [`리스트의 칸은 '이름:종류'로 쓰고 종류는 ${reportCells.join("·")} 중 하나입니다`]: `Write a list column as 'NAME:KIND', where KIND is ${reportCells.join(", ")}`,
  "카드를 찾을 수 없습니다. 이 업무의 카드는 번호로, 다른 업무의 카드는 '업무 이름#번호'로 쓰세요":
    "Card not found. Write a card of this Work by its number and a card of another Work as 'Work name#number'",
  "대화 지우기…": "Delete conversation…",
  "이 대화를 지울까요?": "Delete this conversation?",
  "Jipsa에 있는 이 대화의 기록·붙인 메모·알림이 지워지고 되돌릴 수 없습니다. Claude·Codex가 자기 폴더에 둔 대화 파일은 그대로 남습니다.":
    "Jipsa's record of this conversation, the notes stuck on it and its notices are deleted and cannot be brought back. The conversation files Claude and Codex keep in their own folders stay.",
  "대화를 종료한 뒤 지울 수 있습니다":
    "End the conversation before deleting it",
  "업무 지우기…": "Delete Work…",
  "이 업무를 통째로 지울까요?": "Delete this whole Work?",
  "함께 지워지는 것": "Deleted with it",
  "되돌릴 수 없습니다. Claude·Codex가 자기 폴더에 둔 대화 파일은 그대로 남습니다.":
    "This cannot be undone. The conversation files Claude and Codex keep in their own folders stay.",
  "이 업무의 대화를 모두 종료한 뒤 지울 수 있습니다":
    "End every conversation of this Work before deleting it",
  "이름·메뉴 줄 접기": "Fold the title and menu row",
  "이름·메뉴 줄 펼치기": "Unfold the title and menu row",
  "안 읽음": "Unread",
  "모두 읽기": "Mark all read",
  "자동으로 남기기": "Leave automatically",
  "AI가 알림 남기기": "The AI may leave notices",
  보관: "Keep for",
  "{n}분 이상 걸린 일": "Work that took {n} min or more",
  허용: "Allow",
  "허용 안 함": "Do not allow",
  하루: "1 day",
  "AI가 남김": "Left by the AI",
  "Claude가 이 대화를 백그라운드 세션으로 옮겼습니다. 그대로 쓰면 되고, 대화를 끝내면 같이 끝납니다.":
    "Claude moved this conversation into a background session. Keep using it here; ending the conversation ends that session too.",
  "Jipsa에서는 대화를 백그라운드로 보낼 수 없어 닫았습니다. 다시 열면 이어집니다.":
    "Jipsa cannot send a conversation to the background, so it was closed. Open it again to continue.",
  "다른 Claude 대화가 열려서 화면을 닫았습니다. 대화를 다시 열어 주세요.":
    "Another Claude conversation opened here, so the screen was closed. Open the conversation again.",
  "새 알림 잠깐 띄우기": "Show a new notice briefly",
  "리마인더·마감 알림": "Reminders and due dates",
  "AI에게 칸 부탁하기": "Ask the AI for a section",
  "AI에게 바꿔 달라고 하기": "Ask the AI to change it",
  "AI에게 고쳐 달라고 하기": "Ask the AI to fix it",
  "하는 일과 명령 보기": "What it does and its command",
  "지금 새로 받기": "Refresh now",
  "대화에 넣기": "Put in conversation",
  없음: "None",
  나중에: "Later",
  "칸 지우기": "Delete section",
  "칸 메뉴": "Section menu",
  "칸 이름": "Section name",
  "칸이 하는 일": "What the section shows",
  "하는 일": "Shows",
  "새로 받는 간격": "Refreshes",
  명령: "Command",
  "실행하는 폴더": "Runs in",
  켜기: "Turn on",
  "켜져 있는 칸입니다. 마지막으로 받은 결과입니다.":
    "This section is on. This is its last result.",
  "AI가 만든 칸입니다. 켜면 Jipsa가 아래 명령을 이 컴퓨터에서 반복해 실행합니다. AI가 한 번 돌려 본 결과입니다.":
    "The AI made this section. When you turn it on, Jipsa runs the command below on this computer again and again. This is the result of one run.",
  "이 업무에 대화가 없습니다. 새 대화를 먼저 여세요":
    "This Work has no conversation. Open a new one first",
  "칸을 찾을 수 없습니다": "Could not find the section",
  "이 업무에 같은 이름의 칸이 있습니다":
    "This Work already has a section with this name",
  "아직 켜지 않은 칸입니다": "This section is not turned on yet",
  "명령이 바뀌었습니다. 새 결과와 명령을 다시 확인하세요":
    "The command changed. Check the new result and command again",
  "칸 이름은 {n}자 이내 한 줄로 쓰세요":
    "Write the section name in one line of up to {n} characters",
  "칸이 하는 일은 {n}자 이내 한 줄로 쓰세요":
    "Write what the section shows in one line of up to {n} characters",
  "간격은 {n}~{n} 사이의 분으로 쓰세요":
    "Write how often it refreshes in minutes, from {n} to {n}",
  "{n}초 안에 끝나지 않아 멈췄습니다":
    "Stopped because it did not finish within {n} seconds",
  "명령의 결과가 너무 깁니다": "The command printed too much",
  "명령의 결과가 JSON이 아닙니다": "The command did not print JSON",
  "결과가 {n}줄입니다. {n}줄까지 보여 줍니다. 사람이 보고 할 일이 있는 것만 남기세요":
    "The result has {n} rows and up to {n} are shown. Keep only what leaves the person something to do",
  "결과는 rows 목록이거나 done과 total이 있는 진행이어야 합니다":
    "The result must be a list in rows, or progress with done and total",
  "{n}번째 줄은 객체여야 합니다": "Row {n} must be an object",
  "{n}번째 줄에 text가 없습니다": "Row {n} has no text",
  "미리 알림": "Notify",
  당일만: "On the day",
  "{n}일 전": "{n} d before",
  "알리지 않음": "Off",
  "기본값 ({when})": "Default ({when})",
  "카드 마감": "Card due",
  "메모 리마인더": "Note reminder",
  "{n}초": "{n} s",
  "아직 알림이 없습니다.": "No notices yet.",
  "알림은 {n}~{n}자 한 줄로 쓰세요":
    "Write a notice as one line of {n} to {n} characters",
  [`알림 최대 개수는 ${noticeMaxCounts.join("·")} 중 하나입니다`]: `The notice limit is ${noticeMaxCounts.join(", ")}`,
  "최대 개수": "Most kept",
  "{n}개": "{n}",
  "이전 알림": "Earlier notices:",
  "개 더 보기": " more",
  [`알림 보관 기간은 ${noticeKeepDays.join("·")}일 중 하나입니다`]: `Notices are kept for ${noticeKeepDays.join(", ")} days`,
  "리마인더(카드)": "Card reminders",
  백로그: "Backlog",
  "리마인더(메모)": "Note reminders",
  "바로 보기": "At a glance",
  "메뉴 선택": "Choose",
  마감: "Due",
  마감일: "Due date",
  "AI 질문": "AI's question",
  "내 답": "My answer",
  "내 질문": "My question",
  "그즈음 대화": "Around then",
  "기보에서 보기": "Open in step board",
  "완료 메모": "Completion note",
  "취소 이유": "Cancellation reason",
  "AI에게 묻기": "Ask the AI",
  "수정 요청": "Request changes",
  답하기: "Answer",
  "답 넣음 · AI가 이어갈 차례": "Answered · the AI goes on",
  "답 기다림": "Waiting for your answer",
  취소됨: "Cancelled",
  "업무·이슈 검색": "Search Works or issues",
  "연결 이슈": "Linked issue",
  앞으로: "Forward",
  뒤로: "Back",
  "문서 고르기": "Pick a document",
  "링크 추가": "Add link",
  "＋ 관련 문서": "＋ Related",
  "하위 Task 자료": "From its Tasks",
  "보드로 가기": "Open board",
  "브라우저에서 열기": "Open in browser",
  "위치 열기": "Show in folder",
  "그림 지우기": "Remove picture",
  "그림도 보내기": "Send pictures too",
  "그림을 붙였습니다.": "Picture added.",
  "그림을 붙일 메모를 먼저 고르세요.":
    "Choose a memo to add the picture to first.",
  "메모를 지웠습니다.": "Memo deleted.",
  "이 메모를 지울까요? 붙인 그림도 함께 지워지고 되돌릴 수 없습니다.":
    "Delete this memo? Its pictures go with it and this cannot be undone.",
  "PR 현황": "PR status",
  "Merge 전": "Not merged",
  "Merge 됨": "Merged",
  "배포 대기": "Waiting for deploy",
  "보드에서 이 카드 자리로 가기": "Go to this card on the board",
  "스토리 카드 열기": "Open the Story card",
  배포됨: "Deployed",
  "확인하면 끝남": "Done once you check",
  "수정 요청 이유": "Why it needs changes",
  "무슨 일인지": "What it is",
  "할 일": "To do",
  "한 일": "Done",
  확인함: "Checked",
  미확인: "Not checked",
  "조건과 다름": "Differs from the criteria",
  "내 판단 필요": "Needs my call",
  "어딜 보면 알 수 있는지": "Where to look",
  "AI가 혼자 정한 것·안 한 것·위험":
    "What the AI decided alone, left out, and risks",
  "AI 답": "AI's answer",
  완료하기: "Complete",
  "보낼 대화": "Send to",
  "이 대화는 업무에서 빠졌습니다. 이제 그 업무의 보드와 문서는 쓸 수 없습니다.":
    "This conversation left its Work. That Work's board and documents are no longer available here.",
  "Task에 남기고 보낼 글을 복사했습니다. 이 업무에 대화가 없으니 대화를 연 뒤 붙여 넣으세요.":
    "Kept on the Task and copied. This work has no conversation; open one and paste it.",

  "기존 대화 연결": "Link existing conversation",
  "CLI 세션 ID": "CLI session ID",
  "대화 연결": "Link conversation",
  "대화 ID": "Conversation ID",
  "목록에 없으면 대화 ID를 붙여넣으세요. AI와 작업 폴더는 ID로 찾습니다. 연결 후 기존 세션 재개를 누르세요.":
    "If it is not listed, paste the conversation ID. The AI and work folder are found from the ID. Then choose Resume session.",
  "최근 대화 · 눌러서 고르기": "Recent conversations · click one to choose it",
  "이 컴퓨터에서 찾은 대화가 없습니다":
    "No conversations found on this computer",
  "이 컴퓨터에서 이 ID의 대화를 찾지 못했습니다":
    "No conversation with this ID was found on this computer",
  "대화를 연결했습니다": "Conversation linked",
  "대화 ID 복사": "Copy conversation ID",
  "대화 ID를 복사했습니다": "Conversation ID copied",
  "이미 등록된 대화는 기존 작업 폴더와 설정을 유지합니다.":
    "Already registered conversations keep their working folder and settings.",
  "이 대화를 선택한 업무로 이동할까요? 기존 업무의 문서는 이동하지 않습니다.":
    "Move this conversation to the selected work? Documents stay with the previous work.",
  "업무 상태": "Work status",
  "완료된 업무": "Completed works",
  보류: "Paused",
  문서: "Document",
  "문서 상태": "Document status",
  "문서 종류": "Document kind",
  "작성 중": "Draft",
  "검토 필요": "Needs review",
  "작성 완료": "Document complete",
  채택됨: "Adopted",
  대체됨: "Superseded",
  폐기됨: "Obsolete",
  기획서: "Plan",
  "개발 Spec": "Dev spec",
  "결과 보고서": "Result report",
  "코드 변경 자료": "Code changes",
  리뷰: "Review",
  "테스트 결과": "Test results",
  "상태와 근거를 기록합니다": "Record status and evidence",
  "상태 근거와 확인 결과": "Status evidence and checks",
  "AI·CLI": "AI / CLI",
  사용자: "User",
  "이전 기록": "Legacy record",
  "변경 이력": "Change history",
  "수정한 내용 그대로 전달합니다. 이번 대화에만 적용됩니다.":
    "Your edited message is sent exactly as written, for this conversation only.",
  "수정한 첫 메시지를 새 업무 안내로 바꿀까요?":
    "Replace your edited first message with guidance for the new work?",
  "수정한 첫 메시지를 새 인계 내용으로 다시 만들까요?":
    "Regenerate your edited first message from the changed handoff?",
  "수정한 첫 메시지를 버리고 닫을까요?":
    "Discard the edited first message and close?",
  "시작 설정": "Startup settings",
  "업무 없이 새 대화": "New conversation without work",
  "목록 새로고침": "Refresh list",
  접기: "Fold",
  보기: "View",
  테마: "Theme",
  한지: "Hanji paper",
  맑음: "Clear",
  백지: "White paper",
  미색: "Cream",
  안개: "Mist",
  진주: "Pearl",
  "터미널 글꼴": "Terminal font",
  나눔고딕코딩: "Nanum Gothic Coding",
  "터미널 글자": "Terminal text",
  "드래그하면 복사": "Copy on drag",
  끔: "Off",
  켬: "On",
  작게: "Small",
  보통: "Normal",
  크게: "Large",
  "현재 업무로 새 대화를 시작합니다": "Start a new conversation for this work",
  "지금 업무의 새 터미널을 사이드 패널에 엽니다":
    "Open a new terminal for this work in the side pane",
  "결정·한 일·남은 일·문서를 정리해 새 대화에 넘깁니다. 지금 대화는 그대로 남습니다":
    "Hands the decisions, done work, remaining work and documents to a new conversation. This one stays as it is",
  "새 대화로 인계": "Hand off to a new conversation",
  "변경 내용": "Changes",
  원문: "Source",
  "진행 중": "In progress",
  "상태 미기록": "Status not recorded",
  "현재 버전은 재확인 필요": "Review this version again",
  "변경 파일·커밋·검사 결과와 아직 확인하지 못한 범위를 적으세요.":
    "Record changed files, commits, checks, and anything not yet verified.",
  "이 버전에만 적용됩니다. 새 문서 버전은 상태를 다시 확인합니다.":
    "Applies to this version only. Review status again for new versions.",
  "AI 매크로": "AI macros",
  "대화 메뉴": "Conversation menu",
  "목록에서 숨기기": "Hide from list",
  "목록에 다시 표시": "Show in list",
  "숨긴 대화": "Hidden conversations",
  "대화를 종료한 뒤 숨길 수 있습니다": "Stop the conversation before hiding it",

  "업무 문서": "Work documents",
  "문서 너비 조절": "Resize documents",
  기준: "Basis",
  "기록 없음": "Not recorded",
  "등록된 문서가 없습니다.": "No documents yet.",
  "문서 확대": "Expand document",
  "문서 새 창으로 열기": "Open the document in a new window",
  "대화 옆으로 복원": "Restore beside conversation",
  "사이드 패널 접기": "Collapse the side panel",
  "사이드 패널 접기 · 안의 대화와 터미널은 그대로":
    "Collapse the side panel · its conversations and terminals stay",
  "문서 버전": "Document version",
  "문서 버전 변경 내용": "Document version changes",
  "기보 새 창으로 열기": "Open the step board in a new window",
  "기보 확대": "Expand step board",
  "Task 보드": "Task board",
  "이 대화가 속한 업무의 Task 보드를 엽니다":
    "Open the Task board of the Work this conversation belongs to",
  "터미널·문서·기보를 사이드 패널에 열고 닫습니다":
    "Open and close terminals, documents and step boards in the side panel",
  "AI 없는 터미널": "Terminal without AI",
  "대화·터미널은 새 창으로 열 수 없습니다":
    "Conversations and terminals cannot open in a new window",
  "목록 너비 조절": "Resize navigation",
  "업무 없는 대화": "Conversations without a Work",
  "내가 한 말": "What I said",
  "최근 {n}개": "Latest {n}",
  "아직 한 말이 없습니다": "Nothing said yet",
  모델: "Model",
  "폴더 선택": "Choose folder",
  "CLI 설정 따름": "CLI default",
  "CLI 설정 그대로": "As the CLI is set",
  "시작 설정입니다. 재개 시에는 CLI의 대화 설정을 따릅니다. Permission은 대화를 열 때마다 바꿀 수 있습니다.":
    "Starting settings. A resumed conversation follows the CLI's own settings. The permission can be changed each time the conversation is opened.",
  "시작 설정입니다. 재개 시에는 CLI의 대화 설정을 따릅니다.":
    "Startup settings. Resuming uses the CLI conversation settings.",
  "목록 숨기기": "Hide list",
  "목록 보기": "Show list",
  새로고침: "Refresh",
  업무: "Work",
  "＋ 새 업무": "＋ New work",
  "이 업무로 새 대화": "Start session for this work",
  "연결된 대화 없음": "No session selected",
  "대화 이름": "Session name",
  "기존 세션 재개": "Resume session",
  종료: "Exit",
  "강제 종료": "Force stop",
  "대화에서 시작하세요.": "Start a conversation.",
  "Claude 또는 Codex와 작업할 폴더를 선택하세요.":
    "Choose Claude or Codex and a working directory.",
  "새 대화 시작": "Start new session",
  "↓ 맨 아래로": "↓ Jump to latest",
  "CLI의 기존 / 명령·모델·승인 기능을 그대로 사용합니다.":
    "Use the CLI's existing / commands, model selection and permissions.",
  "새 대화": "New session",
  "새 터미널": "New terminal",
  "탭으로 열기": "Open as a tab",
  "다른 업무의 대화는 동시에 열 수 없습니다":
    "A conversation of another work cannot be open alongside",
  "업무 없는 대화는 동시에 열 수 없습니다":
    "A conversation without a work cannot be open alongside",
  "계속 실행 중": "Still running",
  "대화 종료": "End conversation",
  "열 자리": "Open in",
  가운데: "Middle",
  "대화·터미널": "Chats · terminals",
  "사이드 패널에 열기": "Open in the side panel",
  "화면에서 닫기 · 대화는 계속 실행":
    "Close the view · the conversation keeps running",
  "함께 작업할 AI": "AI provider",
  "작업 폴더": "Working directory",
  "연결할 업무": "Linked work",
  "AI에게 전달할 첫 메시지": "First message sent to the AI",
  "CLI 사용법 · 대화를 시작할 때 AI에게 함께 보냅니다": `${cliName} usage · sent to the AI when the conversation starts`,
  취소: "Cancel",
  "대화 시작": "Start session",
  "새 업무": "New work",
  "업무 이름": "Work title",
  요청: "Request",
  "이슈 번호": "Issue key",
  "매크로 이름": "Macro name",
  "요청과 배경": "Request and background",
  "자료·링크": "References",
  "링크 붙여넣기 · Enter": "Paste a link · Enter",
  "＋ 파일": "＋ File",
  "참고 링크 · 한 줄에 하나": "Reference links · one per line",
  "참고 파일 선택": "Select reference files",
  "파일은 원래 경로로 참조합니다. 이동하거나 삭제하면 AI가 읽을 수 없습니다.":
    "Files are referenced at their original paths. Moving or deleting them makes them unavailable to the AI.",
  "저장은 AI를 실행하지 않습니다. 새 대화에서 AI가 참고자료를 읽고 접근하지 못한 자료를 알립니다.":
    "Saving does not launch AI. In a new session, the AI reads references and reports anything it cannot access.",
  "업무 저장": "Save work",
  이름: "Name",
  저장: "Save",
  "세션 안내": "Session notice",
  확인: "Confirm",
  닫기: "Close",
  "실행 중": "Running",
  터미널: "Terminal",
  "터미널에서 찾기": "Find in terminal",
  "위로 찾기": "Find above",
  "아래로 찾기": "Find below",
  "문서에서 찾기": "Find in document",
  "터미널 끄기": "Close terminal",
  "내 차례": "My turn",
  지난번: "Last time",
  "앱을 끄기 전에 열려 있던 대화": "Conversations open when Jipsa last quit",
  "모두 다시 열기": "Reopen all",
  "실행 중인 대화": "Running conversations",
  "내 차례인 대화": "Conversations waiting for you",
  "일하던 중에 꺼짐": "Stopped while working",
  "내 차례였음": "Was waiting for you",
  "목록 지우기": "Clear list",
  끝남: "Done",
  "끝난 서브에이전트": "Finished agents",
  "업무 보드": "Task board",
  설정: "Settings",
  "사이드 패널": "Side panel",
  "사이드 패널에서 시작하세요": "Start in the side panel",
  "터미널이나 대화를 열어 나란히 작업하세요.":
    "Open a terminal or a conversation to work side by side.",
  "폴더 밖": "Not in a folder",
  목록으로: "Back to list",
  "문서·Task·스토리 검색": "Search documents, Tasks and Stories",
  "이름 · 목적 · 본문 · 연결된 Task와 스토리":
    "Name · purpose · body · linked Tasks and Stories",
  "목적 미기록": "No purpose recorded",
  "검색 결과": "Search results",
  "이름·본문·연결 정보": "Name, body and links",
  "이름·목적 일치": "Name or purpose matches",
  "본문 일치": "Body matches",
  "연결 정보 일치": "Linked card matches",
  "에 연결": " · linked",
  "업무를 고르거나 업무에 연결된 대화를 열면, 그 업무의 문서를 여기서 열 수 있습니다.":
    "Choose a work or open a session linked to one to open its documents here.",
  [`이 업무에는 아직 문서가 없습니다. AI가 ${cliName} save로 저장하면 여기에 나타납니다.`]: `This work has no documents yet. They appear here once the AI saves one with ${cliName} save.`,
  "대화 이름 바꾸기": "Rename conversation",
  언어: "Language",
  꺼짐: "Not running",
  기보: "Step board",
  "▶ 다시 보기": "▶ Replay",
  "생각하는 중": "Thinking",
  "맡긴 일 기다리는 중": "Waiting for delegated work",
  "읽는 중": "Reading",
  "고치는 중": "Editing",
  "찾는 중": "Searching",
  "보는 중": "Browsing",
  "작업 중": "Working on",
  "새 대화를 시작하면 여기에 표시됩니다.": "New sessions will appear here.",
  "대화를 선택하세요": "Select a session",
  "대화 실행": "Launch session",
  "업무 없이 시작": "Start without work",
  제거: "Remove",
  "터미널 연결 중": "Connecting terminal",
  "종료됨 · 대화 열기를 눌러 다시 여세요.":
    "Exited · Select Open conversation to open it again.",
  "대화 기록 복원 중": "Restoring terminal history",
  "연결 확인 중": "Checking connection",
  "실행 중인 대화의 입력란에서 이미지를 첨부하세요.":
    "Attach images in a running session.",
  "이미지를 준비하고 있습니다…": "Preparing image…",
  스크린샷: "Screenshot",
  "CLI가 응답을 마치고 일반 대화 입력을 기다리는 상태인가요? 현재 입력을 비우고 {exit}를 전송합니다. 작업 중이거나 승인 화면이라면 닫기를 누르세요.":
    "Is the CLI idle at its regular prompt? This clears the input and sends {exit}. Press Close if it is working or showing an approval prompt.",
  "{exit}를 보냈습니다. 대화가 끝나면 '종료됨'으로 바뀝니다. 응답하지 않을 때만 강제 종료를 쓰세요.":
    "Sent {exit}. The conversation shows as stopped once it ends. Use Force stop only if it does not respond.",
  "셸을 닫습니다. 실행 중인 명령이 있으면 먼저 끝내세요.":
    "This closes the shell. Finish any running command first.",
  "{exit}를 보냈습니다. 셸이 닫히면 '종료됨'으로 바뀝니다.":
    "Sent {exit}. The terminal shows as stopped once the shell closes.",
  "이 칸을 채우세요.": "Fill in this field.",
  "이 대화는 지금 꺼져 있습니다.": "This conversation is not running.",
  "대화 열기": "Open conversation",
  "처음 실행이 끝나지 않았습니다. 다시 열면 처음부터 시작합니다.":
    "The first run did not finish. Opening it again starts from the beginning.",
  "CLI 프로세스를 강제로 종료할까요? 진행 중인 처리나 저장이 중단될 수 있습니다.":
    "Force stop the CLI process? Ongoing work or saving may be interrupted.",
  "앱과 화면 버전이 다릅니다. 다시 실행하세요.":
    "App and view versions differ. Restart the app.",
  일반: "Normal",
  종류: "Type",
  "확인할 범위": "Scope to check",
  "스토리 전체": "The whole story",
  "업무 전체": "The whole work",
  참고용: "For reference",
  "★ 참고용": "★ Reference",
  불필요: "Unneeded",
  "최근 사용": "Last used",
  "최초 실행": "First launched",
  생성: "Created",
  "최근 사용 기록 없음": "No last-use record",
  "Jipsa에서 시작하거나 입력한 시각": "Last start or input in Jipsa",
  " 대화 · ": " session · ",
  " · 입력란에 전달했습니다. Enter로 전송하세요.":
    " · Added to input. Press Enter to send.",
  "\r\n[이전 출력 일부 생략]\r\n": "\r\n[Earlier output truncated]\r\n",
  배포: "Deploys",
  "지난 배포": "Past deploys",
  "배포 보기": "View deploy",
  "배포 보기 닫기": "Close the deploy view",
  닫힘: "Closed",
  카드: "Card",
  예정: "Planned",
  항목: "Items",
  "순서는 단계 번호 대신 먼저 나갈 서비스 이름으로 적으세요. 예: gateway:api@a91c0e2, 기다릴 것이 없으면 gateway@a91c0e2":
    "Write the order with the name of the service that goes out first, not a step number. For example gateway:api@a91c0e2, or gateway@a91c0e2 when it waits for nothing",
  "릴리즈 노트 복사": "Copy release notes",
  복사했습니다: "Copied",
  "나가는 순서": "Deploy order",
  "순서 이유": "Why this order",
  "{service} 다음": "after {service}",
  서비스: "Service",
  넘어감: "Went over",
  "보류 중": "On hold",
  "배포 전으로": "Mark not deployed",
  언제든: "Any time",
  "커밋 없음": "No commit",
  "전체 배포 순서": "Whole deploy order",
  "모두 배포됨": "All deployed",
  "서비스는 한 번씩 · 체크하면 스토리·카드가 따라옵니다":
    "Each service once \u00b7 check one and its stories and cards follow",
  "업무별 배포 순서": "Order by Work",
  "업무별 배포 항목": "Items by Work",
  "배포 순서 선정 사유": "Why this order",
  "사유 없음": "No reason yet",
  "직접 적기": "Write it",
  "AI에게 요청": "Ask the AI",
  "AI에게 수정 요청": "Ask the AI to revise",
  '"{name}" 배포에서 이 업무의 배포 순서 선정 사유가 비어 있습니다. 지금 순서: {order}. 카드와 코드에서 왜 이 순서인지 확인해 주세요.':
    'In the deploy "{name}" this Work has no reason for its deploy order. Order now: {order}. Check the cards and the code for why it is this order.',
  '"{name}" 배포에서 이 업무의 배포 순서 선정 사유를 다시 봐 주세요. 지금 순서: {order}. 지금 사유: {why}. 카드와 코드에서 순서와 사유가 맞는지 확인해 주세요.':
    'In the deploy "{name}" please look again at the reason for this Work\'s deploy order. Order now: {order}. Reason now: {why}. Check them against the cards and the code.',
  [`화살표마다 한 줄씩 "앞 → 뒤: 어기면 깨지는 것"을 ${cliName} deploy why "{name}" "사유"로 적어 주세요.`]: `Write one line per arrow, "before → after: what breaks if this is not kept", with ${cliName} deploy why "{name}" "reason".`,
  "순서 자체가 틀렸으면 고치기 전에 알려 주세요.":
    "If the order itself is wrong, tell me before changing it.",
  "이 업무의 배포 순서: {order}. 지금 사유: {why}. 사유에 빠진 화살표가 있을 때만:":
    'Deploy order of this Work: {order}. Current reason: "{why}". Only if the reason misses an arrow:',
  "이 업무의 배포 순서: {order}. 사유가 아직 없습니다.":
    "Deploy order of this Work: {order}. There is no reason yet.",
  "업무마다 정한 순서와 이유": "Each Work's order and reason",
  "보드에서 보기": "Show on board",
  "링크 열기": "Open link",
  칸: "Columns",
  "닫아도 이 항목은 다 나가지 않은 상태로 남습니다.":
    "These items stay not fully deployed after closing.",
  "배포 닫기": "Close deploy",
  "배포 지우기": "Delete deploy",
  "배포 서비스의 머지 커밋": "Merge commits of the services to deploy",
  예정일: "Planned",
  "배포에서 빼기": "Remove from deploy",
  "정말 빼기": "Remove",
  "이번에 안 나가는 항목을 배포에서 뺍니다. 카드에 기록이 남습니다.":
    "Takes an item that is not shipping out of this deploy. The card keeps a record.",
  "스토리·카드는 그대로 남습니다.": "Stories and cards stay as they are.",
  지우기: "Delete",
  "남은 항목 확인": "Items still open",
  "배포 태그 보이기": "Show deploy tag",
  "이 업무의 왼쪽 태그만 바뀝니다.":
    "Changes only this Work's tag on the left.",
  지도: "Map",
  "보드·지도·목록 보기": "Board, map and list views",
  "Task 거르기": "Filter Tasks",
  "카드 찾기 · 번호나 말": "Find a card · number or words",
  "이 업무": "This Work",
  고르기: "choose",
  "그 업무 보드로": "go to that Work board",
  "Enter로 열기": "Enter to open",
  '"왜"에서 찾음': 'found in "why"',
  "완료 조건에서 찾음": "found in the criteria",
  "기록에서 찾음": "found in the record",
  "찾은 카드가 없습니다": "No card found",
  "더 있습니다. 말을 더 적어 보세요": "There are more. Add more words",
  사용법: "Getting started",
  "쉬는 동안 압축 (Claude)": "Compact while idle (Claude)",
  "켬 · Claude 기본": "On · Claude default",
  "20만 토큰이 넘는 대화가 1시간쯤 쉬면 Claude가 스스로 압축합니다. 끄면 쉬었다가 보내는 첫 메시지가 느려지고 사용량을 더 씁니다. 새로 시작하거나 이어 가는 대화부터 적용됩니다.":
    "Claude compacts a conversation over 200K tokens by itself after it sits idle for about an hour. Turning this off makes the first message after a break slower and uses more of your plan. It applies to conversations started or resumed afterwards.",
  화면: "Display",
  "AI 대화": "AI conversations",
  "앱 크기": "App size",
  매크로: "Macros",
  "보관 기간": "Keep for",
  "화면 언어": "Interface language",
  철학: "Philosophy",
  "할 수 있는 것": "What it does",
  한계: "Limits",
  판: "Build",
  "업데이트 확인": "Check for updates",
  "확인하는 중…": "Checking…",
  "최신 판입니다.": "This is the latest build.",
  "새 판을 받지 못했습니다": "Could not get the new build",
  "새 판을 받지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 해 보세요.":
    "Could not get the new build. Check your connection and try again in a moment.",
  "새 판을 내려받지 못했습니다. 인터넷 연결을 확인하고 다시 해 보세요.":
    "Could not download the new build. Check your connection and try again.",
  "내려받은 새 판이 온전하지 않아 설치하지 않았습니다. 다시 해 보세요.":
    "The downloaded build is not intact, so it was not installed. Try again.",
  "Jipsa는 Apple Silicon Mac에서만 쓸 수 있습니다. 이 Mac은 Intel 프로세서입니다.":
    "Jipsa runs on Apple Silicon Macs only. This Mac has an Intel processor.",
  [updateReady]:
    "The new build is ready. After you quit Jipsa, it reopens on the new build automatically. You can also reopen it yourself.",
  무제한: "Unlimited",
  "실시간 기보 기록": "Record step boards live",
  "기보 보관 기간은 1일 이상으로 쓰세요": "Keep step boards for at least 1 day",
  "스토리 순서 끌기": "Drag to reorder Story",
  "끌어서 스토리 순서 바꾸기": "Drag to reorder Stories",
  "끌어서 항목 순서 바꾸기": "Drag to reorder items",
  "스토리 펼치기": "Expand Story",
  "스토리 접기": "Collapse Story",
  "답변 필요": "Answer needed",
  "검토 대기": "Awaiting review",
  중요: "Important",
  주의: "Caution",
  "볼 곳": "Where to look",
  근거: "Evidence",
  "카드 열기": "Open card",
  "업무 보드 열기": "Open the Work board",
  "Task 목록": "Task list",
  번호: "Number",
  제목: "Title",
  "스토리 지도": "Story map",
  "목표 문서": "Goal document",
  "다른 업무로 이어 가기…": "Continue in another work…",
  "다른 업무로 이어 가기": "Continue in another work",
  "사본으로 넘길 문서": "Documents to copy",
  "넘길 Task": "Tasks to send",
  "지시 넣기": "Insert instruction",
  "AI가 결정 요약을 써서 받을 업무에 같은 AI·같은 폴더의 새 대화를 엽니다. 이 대화는 그대로 남습니다.":
    "The AI writes a summary of the decisions and opens a new conversation with the same AI and folder in the receiving work. This conversation stays as it is.",
  열기: "Open",
  "배포를 찾을 수 없습니다": "Deploy not found",
  "대화를 찾을 수 없습니다": "Conversation not found",
  "HTML 문서만 브라우저에서 엽니다": "Only HTML documents open in the browser",
  "앱 종료 중입니다": "The app is quitting",
  "허용되지 않은 화면": "Screen not allowed",
  "앱과 화면 버전이 다릅니다. 다시 실행하세요":
    "The app and screen versions differ. Restart the app",
  "파일 선택 버튼으로 참고자료를 선택하세요":
    "Choose reference files with the file button",
  "이미지는 {n}MB 이내로 첨부하세요": "Attach images up to {n} MB",
  [imageFormatHint]: `Use ${imageFormats} images`,
  "지원하지 않는 링크입니다": "Unsupported link",
  "올바른 링크를 사용하세요": "Use a valid link",
  "파일 링크를 연 대화의 작업 폴더가 필요합니다":
    "A file link needs the working directory of its conversation",
  "파일이나 폴더를 찾을 수 없습니다": "File or folder not found",
  "파일을 찾을 수 없습니다": "File not found",
  "파일이나 폴더가 아닙니다": "Not a file or folder",
  "앱 종료 중에는 대화를 시작할 수 없습니다":
    "Conversations cannot start while the app is quitting",
  "이미 실행 중인 대화입니다": "This conversation is already running",
  "기존 세션 재개를 사용하세요": "Use Resume session",
  "이 대화는 다른 Jipsa 터미널에서 실행 중입니다":
    "This conversation is running in another Jipsa terminal",
  "실행 중인 터미널이 없습니다": "No terminal is running",
  "Codex 연결 프로세스가 종료됐습니다. 대화를 다시 여세요.":
    "The Codex connection process exited. Open the conversation again.",
  "지원하지 않는 Codex 통신 형식입니다": "Unsupported Codex message format",
  "Codex 통신 응답이 너무 큽니다": "Codex response is too large",
  "Codex 대화 ID를 확인하지 못했습니다":
    "Could not confirm the Codex conversation ID",
  "Codex 기록을 읽지 못했습니다": "Could not read the Codex history",
  "Codex 쓰기 허용 폴더 설정이 올바르지 않습니다":
    "The Codex writable folder setting is invalid",
  "Codex 데이터 폴더 권한 설정을 읽지 못했습니다":
    "Could not read the Codex data folder permission setting",
  "Codex 권한 설정 응답이 없습니다":
    "Codex did not answer the permission setting",
  "지원하지 않는 모델 또는 effort입니다": "Unsupported model or effort",
  "지원하지 않는 AI": "Unsupported AI",
  "처음 실행이 끝나지 않아 이어갈 대화가 없습니다. 대화를 다시 열면 처음부터 시작합니다":
    "The first run did not finish, so there is no conversation to continue. Opening it again starts from the beginning",
  "CLI 대화 ID가 확인되지 않았습니다. 복제해서 물을 수 없습니다":
    "The CLI conversation ID is not confirmed, so a copy cannot be asked",
  "질문은 제어문자 없이 {n}자까지 입력하세요":
    "Enter a question of up to {n} characters without control characters",
  "판 번호는 양의 정수입니다": "Version number must be a positive integer",
  "이 업무가 아닌 다른 업무를 고르세요": "Choose a Work other than this one",
  "닫힌 배포입니다": "Deploy is closed",
  "열린 배포가 없습니다": "No open deploy",
  "카드를 묶으려면 업무가 있는 대화에서 하세요":
    "Link cards from a conversation that has a Work",
  "카드 없이 넣을 때는 --note로 한 줄 설명을 적으세요":
    "Without a card, add a one-line description with --note",
  "설명은 한 줄, {n}자 이내로 적으세요":
    "Keep the description to one line of up to {n} characters",
  "업무를 찾을 수 없습니다": "Work not found",
  "이름이 같은 업무가 여럿입니다. 업무 ID로 적으세요":
    "Several Works have this name. Use the Work ID",
  "이름이 같은 서브에이전트가 여럿입니다. ID로 적으세요":
    "Several subagents have this name. Use the ID",
  "정확한 문서 ID를 지정하세요": "Specify the exact document ID",
  "문서 기준 버전을 지정하세요": "Specify the document base version",
  "근거는 제어문자 없이 {n}자까지 입력하세요":
    "Enter evidence of up to {n} characters without control characters",
  "조회한 상태 revision을 지정하세요. 기록이 없으면 0입니다":
    "Specify the status revision you read. It is 0 when there is no record",
  "잘못된 기록 경로입니다": "Invalid record path",
  "목적은 {n}자 이하 한 줄이어야 합니다":
    "Purpose must be one line of up to {n} characters",
  "목적을 적으세요": "Write a purpose",
  "문서 종류 또는 ID가 필요합니다": "Document kind or ID is required",
  "버전은 양의 정수여야 합니다": "Version must be a positive integer",
  "등록된 문서가 없습니다": "No such document",
  "폴더 이름은 {n}자 이하 한 줄이어야 합니다":
    "Folder name must be one line of up to {n} characters",
  "비교할 두 버전이 필요합니다": "Two versions are needed to compare",
  "비교할 문서 ID가 필요합니다": "Document ID to compare is required",
  "문서 버전이 필요합니다": "Document version is required",
  "메모는 {n}자, 인용은 {n}자 이내의 일반 텍스트를 사용하세요":
    "Use plain text: notes up to {n} characters, quotes up to {n}",
  "메모를 입력하세요": "Enter a note",
  "메모 위치는 기준 문서 안의 유효한 줄 범위여야 합니다":
    "The note must point to a valid line range in its document",
  "메모를 찾을 수 없습니다": "Note not found",
  "메모의 기준 문서와 인용은 변경할 수 없습니다":
    "A note's document and quote cannot change",
  "전달할 메모를 {n}~{n}개 선택하세요": "Select {n} to {n} notes to send",
  "지시문이 {n}자를 넘습니다. 메모를 나누어 선택하세요":
    "The instruction is over {n} characters. Select fewer notes",
  "순서 사유는 {n}자 이내로 적으세요":
    "Order reason must be up to {n} characters",
  "대응은 {n}자 이내의 글로 적으세요":
    "Write the response as text of up to {n} characters",
  "{n} MiB 이내의 UTF-8 파일을 사용하세요": "Use a UTF-8 file of up to {n} MiB",
  "파일이 변경됐습니다. 다시 등록하세요": "The file changed. Add it again",
  "UTF-8 문서만 지원합니다": "Only UTF-8 documents are supported",
  "이어갈 대화와 검토한 내용이 필요합니다":
    "The conversation to continue and the reviewed content are required",
  "원래 대화와 같은 업무에서 이어가세요":
    "Continue in the same Work as the original conversation",
  "업무 상태: active(진행 중), paused(보류), done(완료)":
    "Work status: active, paused, done",
  "첫 메시지는 제어문자 없이 {n}자까지 입력하세요":
    "Enter a first message of up to {n} characters without control characters",
  "이미 업무에 연결된 대화입니다. 다른 업무로 옮기려면 대화를 종료한 뒤 그 업무의 기존 대화 연결을 쓰세요":
    "This conversation already belongs to a Work. To move it, stop the conversation and use Link existing conversation in the other Work",
  "이미 이 업무의 대화입니다": "This conversation is already in this Work",
  "업무가 없는 대화입니다": "This conversation has no Work",
  "대화 표시": "Conversation flag",
  "카드에 붙이려면 업무를 고르세요": "Choose a Work to stick it on a card",
  "붙일 스토리나 카드를 찾을 수 없습니다":
    "Story or card to stick on not found",
  "변경할 상태가 필요합니다": "Status to change to is required",
  "잘못된 메모 상태입니다": "Invalid note status",
  "보관 상태가 필요합니다": "Archive status is required",
  "실행 관리자가 없습니다": "No run manager",
  "메모 순서가 올바르지 않습니다": "Invalid note order",
  "codex, claude 또는 터미널을 선택하세요": "Choose codex, claude or terminal",
  "연결할 업무가 필요합니다": "A Work to link is required",
  "올바른 CLI 세션 ID(UUID)를 입력하세요":
    "Enter a valid CLI session ID (UUID)",
  "실행 중인 대화를 종료한 뒤 업무를 변경하세요":
    "Stop the running conversation before changing its Work",
  "연결된 업무가 변경되었습니다. 다시 확인하세요":
    "The linked Work changed. Check again",
  "대화가 변경되었습니다. 다시 확인하세요":
    "The conversation changed. Check again",
  "작업 폴더가 아닙니다": "Not a working directory",
  "잘못된 모델입니다": "Invalid model",
  "잘못된 effort입니다": "Invalid effort",
  "잘못된 권한입니다": "Invalid permission",
  "숨김 상태가 필요합니다": "Hidden status is required",
  "대화가 바뀌었거나 종료됐습니다. 사용할 대화에서 매크로를 다시 여세요":
    "The conversation changed or ended. Open the macro again from the conversation you want",
  "text가 필요합니다": "text is required",
  "알 수 없는 명령입니다": "Unknown command",
  "지시문은 {n}~{n}자여야 하며 터미널 제어문자를 포함할 수 없습니다":
    "Instructions must be {n} to {n} characters without terminal control characters",
  "매크로를 찾을 수 없습니다": "Macro not found",
  "매크로 이름·설명·업무 안내 설정을 확인하세요":
    "Check the macro name, description and Work guide settings",
  "태그는 {n}~{n}자 한 줄이어야 합니다":
    "A tag must be one line of {n} to {n} characters",
  "태그는 목록으로 보내세요": "Send tags as a list",
  "태그는 {n}개까지 붙일 수 있습니다": "Up to {n} tags",
  "Task 번호는 양의 정수입니다": "Task number must be a positive integer",
  "Task를 찾을 수 없습니다": "Task not found",
  "새 Task의 상태": "New Task status",
  "보낸 글 종류": "Reply kind",
  "보낸 글": "Reply",
  "막힘 질문": "Blocking question",
  "참고자료 설명": "Reference description",
  이유: "Reason",
  "스토리 안에 스토리를 둘 수 없습니다": "A Story cannot contain a Story",
  "닫힌 스토리에는 Task를 넣을 수 없습니다":
    "Tasks cannot be added to a closed Story",
  "확인할 범위는 QA Task에만 지정합니다": "Only QA Tasks have a scope to check",
  "QA Task 자신은 확인할 범위가 될 수 없습니다":
    "A QA Task cannot be its own scope",
  "스토리는 하위 Task가 될 수 없습니다": "A Story cannot be a child Task",
  "하위 Task 밑에는 하위 Task를 두지 않습니다":
    "Child Tasks cannot have child Tasks",
  "닫힌 Task에는 하위 Task를 넣을 수 없습니다":
    "Child Tasks cannot be added to a closed Task",
  "완료 조건을 적어야 완료할 수 있습니다":
    "Write acceptance criteria before completing",
  "하위 Task는 부모 Task와 같은 스토리에 둡니다. 부모 Task를 옮기세요":
    "Child Tasks stay in their parent's Story. Move the parent Task",
  "스토리는 넘기지 않습니다. 밑의 Task를 하나씩 넘기세요":
    "Stories are not sent. Send their Tasks one by one",
  "닫힌 Task는 넘기지 않습니다": "Closed Tasks are not sent",
  "넘긴 Task는 다시 열지 않습니다. 받은 업무의 Task에서 이어 가세요":
    "A Task that was sent is not opened again. Continue on the Task in the Work that received it",
  "같은 업무로는 넘기지 않습니다": "Cannot send to the same Work",
  "완료된 업무는 고를 수 없습니다. 다른 업무를 고르세요":
    "A done Work cannot be chosen. Choose another Work",
  "완료 조건의 답": "Acceptance criteria answer",
  "어딜 보면 알 수 있는지를 적으세요": "Write where to look",
  "답을 적으세요": "Write an answer",
  "질문을 적으세요": "Write a question",
  "이유를 적으세요": "Write a reason",
  "참고자료는 목록으로 보내세요": "Send references as a list",
  "관련 Task는 번호 목록으로 보내세요":
    "Send related Tasks as a list of numbers",
  "자기 자신은 관련 Task가 될 수 없습니다":
    "A Task cannot be related to itself",
  "문구 종류: answer, question, return, cancel":
    "Reply kind: answer, question, return, cancel",
  "잘못된 입력입니다": "Invalid input",
  "대화가 변경되었습니다. 최신 상태를 조회하세요":
    "The conversation changed. Reload the latest state",
  "업무가 변경되었습니다. 최신 상태를 조회하세요":
    "The Work changed. Reload the latest state",
  "메모가 변경되었습니다. 최신 상태를 조회하세요":
    "The note changed. Reload the latest state",
  "Task가 변경되었습니다. 최신 상태를 조회하세요":
    "The Task changed. Reload the latest state",
  "배포가 변경되었습니다. 최신 상태를 조회하세요":
    "The deploy changed. Reload the latest state",
  "대화 이름은 {n}자 이내로 입력하세요":
    "Conversation name must be up to {n} characters",
  "배포 이름은 {n}자 이내로 적으세요":
    "Deploy name must be up to {n} characters",
  "배포 이름을 적으세요": "Write a deploy name",
  "배포 예정일은 2026-11-04처럼 적으세요":
    "Write the deploy date like 2026-11-04",
  "배포할 서비스를 하나 이상 적으세요": "Enter at least one service to deploy",
  "서비스 이름은 {n}자 이내로 적으세요":
    "Service name must be up to {n} characters",
  "단계 번호와 먼저 나갈 서비스를 함께 적을 수 없습니다":
    "A step number and services to go out first cannot be written together",
  "단계 번호는 1 이상의 정수입니다":
    "Step number must be an integer of 1 or more",
  "머지 커밋은 {n}~{n}자리 커밋 해시로 적으세요":
    "Merge commit must be a {n} to {n} character commit hash",
  "서비스는 이름[:먼저 나갈 서비스][@머지커밋]으로 쓰세요. 예: gateway:api@a91c0e2":
    "Write a service as NAME[:BEFORE][@MERGE_COMMIT], e.g. gateway:api@a91c0e2",
  "링크는 http:// 또는 https://로 시작하는 {n}자 이내 주소로 적으세요":
    "Links must start with http:// or https:// and be up to {n} characters",
  "배포 항목 상태": "Deploy item status",
  "메모 이름이 올바르지 않습니다": "Invalid note name",
  [`메모 색은 ${noteColors.join(", ")} 중 하나입니다`]: `Note color must be ${noteColors.join(", ")}`,
  "붙일 카드 번호가 올바르지 않습니다": "Invalid card number to stick on",
  "메모 위치는 가로와 세로를 모두 0에서 1 사이로 보내세요":
    "Send both note coordinates as fractions between 0 and 1",
  "메모 크기·각도·위치는 숫자로 보내세요":
    "Send note size, angle and position as numbers",
  "메모는 {n}자 이내로 작성하세요": "Notes must be up to {n} characters",
  "새 메모에는 version을 지정하지 마세요": "Do not set version on a new note",
  "메모의 version이 필요합니다": "Note version is required",
  "문서 상태가 변경되었습니다. 최신 상태를 다시 읽어 주세요":
    "The document status changed. Read the latest state again",
  "같은 종류의 문서가 여러 개입니다. list에서 document_id를 선택하세요":
    "There are several documents of this kind. Pick a document_id from the list",
  "문서 종류를 바꿀 수 없습니다": "Document kind cannot change",
  "로그인 셸을 찾을 수 없습니다": "Login shell not found",
  "node를 찾을 수 없습니다": "node not found",
  "작업 내용은 목록으로 보내세요": "Send work items as a list",
  "작업 내용의 작은 제목은 {n}자 이내 한 줄로 쓰세요":
    "Work item headings must be one line of up to {n} characters",
  "요약은 {n}자 이내 한 줄로 입력하세요":
    "Summary must be one line of up to {n} characters",
  "요약을 적으세요": "Write a summary",
  "체크리스트 항목은 {n}자 이내 한 줄로 입력하세요":
    "A checklist item must be one line of up to {n} characters",
  "체크리스트 항목을 적으세요": "Write the checklist item",
  "마감일은 2026-11-04처럼 적고, 지우려면 none을 쓰세요":
    "Write the due date like 2026-11-04, or none to clear it",
  "취소에는 하지 않기로 한 이유가 필요합니다":
    "Cancelling needs a reason for not doing it",
  "스토리에는 종류를 두지 않습니다": "Stories have no type",
  "체크리스트는 목록으로 보내세요": "Send the checklist as a list",
  "스토리에는 체크리스트를 두지 않습니다. Task를 만들어 스토리 밑에 두세요":
    "Stories have no checklist. Create Tasks under the Story instead",
  "잘못된 터미널 크기": "Invalid terminal size",
  "종료된 세션입니다. 기존 세션을 재개하세요":
    "This session has ended. Resume the existing session",
  "잘못된 출력 위치": "Invalid output position",
  "CLI 프로세스 종료를 확인하지 못했습니다":
    "Could not confirm the CLI process exited",
  "업무 이름은 {n}자 이내로 작성하세요":
    "Work name must be up to {n} characters",
  "요청은 {n}자 이내로 작성하세요": "Request must be up to {n} characters",
  "참고자료는 {n}개 이내로 첨부하세요": "Attach up to {n} references",
  "잘못된 참고자료입니다": "Invalid reference",
  "이슈 번호는 PROJ-1234처럼 쓰세요": "Write issue keys like PROJ-1234",
  "올바른 참고 링크를 입력하세요": "Enter a valid reference link",
  "더 붙일 문서가 없습니다": "No more documents to add",
  "HTTP(S) 참고 링크를 사용하세요": "Use an HTTP(S) reference link",
  "사진을 찾을 수 없습니다": "Picture not found",
  "그림을 찾을 수 없습니다": "Picture not found",
  "지원하지 않는 언어입니다": "Unsupported language",
  "잘라 낼 영역이 비어 있습니다": "The area to crop is empty",
  "표시할 서비스를 적으세요": "Enter the services to mark",
  "목표 문서는 다른 업무로 보낼 수 없습니다. 받는 업무의 목표는 그 업무에서 save goal로 정하세요. 내용을 넘기려면 다른 종류로 저장해 보내거나 continue --summary에 담으세요":
    "A goal document cannot be sent to another Work. Set the receiving Work's goal there with save goal. To pass the content on, save it as another kind and send that, or put it in continue --summary",
  "관련 문서는 {n}개까지입니다": "Up to {n} related documents",
  "관련 문서 설명은 {n}자 이내 한 줄입니다":
    "A related document description must be one line of up to {n} characters",
  "관련 문서는 문서 ID나 http(s)·jipsa:// 링크로 붙이세요":
    "Attach related documents by document ID or an http(s) or jipsa:// link",
  "관련 문서로 붙일 문서를 찾을 수 없습니다":
    "Document to attach as related not found",
  "그림은 {n}개까지 저장합니다": "Up to {n} drawings are saved",
  "그림이 너무 큽니다": "The drawing is too large",
  "그림 번호와 이미지가 필요합니다": "A drawing number and image are required",
  "티켓은 PROJ-1234처럼 적고, 지우려면 none을 쓰세요":
    "Write the ticket like PROJ-1234, or none to clear it",
  "사진은 목록으로 보내세요": "Send pictures as a list",
  "사진마다 파일과 {n}자 이내 한 줄 설명이 필요합니다":
    "Each picture needs a file and a one-line description of up to {n} characters",
  "머지 커밋은 서비스@커밋해시로 적고(예: payment-api@a91c0e2), 지우려면 none을 쓰세요":
    "Write merge commits as service@commit hash (e.g. payment-api@a91c0e2), or none to clear them",
};
function englishStates(
  names: string,
  type: "conjunction" | "disjunction" = "disjunction",
) {
  const words = names
    .split("·")
    .map((name) => name.match(/\((\w+)\)$/)?.[1] ?? english(name));
  return new Intl.ListFormat("en", { type }).format(words);
}
const cliPattern = cliName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns: [RegExp, string | ((...match: string[]) => string)][] = [
  [/^명령이 실패했습니다: (.+)$/, "The command failed: $1"],
  [
    /^(\d+)번째 줄의 (.+) 값을 쓸 수 없습니다$/,
    "Row $1 has a $2 value that cannot be used",
  ],
  [
    /^--as는 (.+)입니다$/,
    (_, modes) => "--as must be " + modes.split(" 또는 ").join(" or "),
  ],
  [
    /^(.+): 비어 있지 않은 문자열이 필요합니다$/,
    (_, label) => english(label) + ": a non-empty string is required",
  ],
  [/^(.+): 문자열이 필요합니다$/, "$1: a string is required"],
  [
    /^작업본 자리에 파일을 쓸 수 없어 아무것도 바꾸지 않았습니다\((.+?)\): (.+)\. 이 경로에 쓸 수 있게 한 뒤 같은 명령을 다시 실행하세요$/,
    "Could not write the working copy, so nothing was changed ($1): $2. Make this path writable and run the same command again",
  ],
  [
    /^(.+): 제어문자 없이 ([\d,]+)자까지 입력하세요$/,
    (_, label, limit) =>
      english(label) + `: up to ${limit} characters without control characters`,
  ],
  [
    /^완료 조건 (\d+)번: 확인한 방식과 결과를 적으세요$/,
    "Acceptance criterion $1: write how you checked it and the result",
  ],
  [
    /^완료 조건은 (\d+)개입니다\. (\d+)번 조건은 없습니다$/,
    "There are $1 acceptance criteria. Criterion $2 does not exist",
  ],
  [
    /^완료 조건 (\d+)번의 답이 겹칩니다\. 상태 하나와 설명 하나만 적으세요$/,
    "Criterion $1 has overlapping answers. Give one status and one description",
  ],
  [/^질문 (\d+)번이 없습니다$/, "Question $1 does not exist"],
  [
    /^#(\d+)은 #(\d+)과 같은 칸\(스토리·상태\)에 있지 않습니다$/,
    "#$1 is not in the same column (Story and status) as #$2",
  ],
  [/^#(\d+)은 스토리가 아닙니다$/, "#$1 is not a Story"],
  [/^#(\d+)은 Task가 아닙니다$/, "#$1 is not a Task"],
  [
    /^#(\d+) Task는 아직 열려 있습니다\. 남은 일은 그 Task에서 하세요$/,
    "Task #$1 is still open. Do the remaining work there",
  ],
  [
    /^#(\d+)은 스토리 #(\d+)의 카드입니다\. 배포 항목은 스토리 #\2에 적으세요$/,
    "#$1 is a card in Story #$2. Add deploy items to Story #$2",
  ],
  [/^(.+)에 ([#L]\d+) 항목이 없습니다$/, "$1 has no item $2"],
  [
    /^(.+)에 (.+) 서비스가 없습니다\. 이 배포의 서비스: ([\s\S]*)$/,
    "$1 has no service $2. Services in this deploy: $3",
  ],
  [/^(.+)를 한 항목에 두 번 적었습니다$/, "$1 is written twice in one item"],
  [
    /^(.+)보다 먼저 나갈 서비스 이름을 \+로 이어 적으세요\. 자기 자신은 적지 않습니다$/,
    "Write the services that go out before $1, joined with +; not $1 itself",
  ],
  [
    /^열린 배포 "(.+)"이 이미 있습니다\. 다른 이름을 쓰거나, 합치려면 항목을 그 배포에 다시 묶으세요$/,
    'An open deploy "$1" already exists. Use another name, or to merge them, add the items to that deploy again',
  ],
  [
    /^머지 커밋이 없는 서비스는 배포에 묶을 수 없습니다: (.+)\. 머지한 뒤 (.+)@커밋으로 적어 묶고, 머지 전이거나 revert했으면 묶지 마세요\(이미 묶였으면 배포에서 빼세요\)$/,
    "A service without a merge commit cannot be added to a deploy: $1. After merging, write it as $2@commit; do not add it before the merge or after a revert (if it is already in, take it out of the deploy)",
  ],
  [
    /^카드 #(\d+)은 QA·리뷰 카드라 배포에 묶지 않습니다\. 변경을 실제로 한 카드를 찾거나 새로 만들어 그 카드를 묶으세요$/,
    "Card #$1 is a QA or review card, so it does not go into a deploy. Find the card that actually made the change, or create one with task add, and add that card",
  ],
  [
    /^카드 #(\d+)에 머지한 PR이 연결되지 않아 배포에 묶을 수 없습니다\. 배포에는 그 변경을 실제로 한 카드를 묶습니다\. 이 카드가 그 카드면 머지한 PR을 적고 머지됨으로 표시한 뒤 다시 묶고, 확인·답변만 하는 카드면 변경을 한 카드를 찾거나 새로 만들어 묶으세요\. PR 주소를 모르면 지어내지 말고 사용자에게 물으세요$/,
    "Card #$1 has no merged PR linked, so it cannot be added to a deploy. A deploy takes the card that actually made the change. If that is this card, link its merged PR with task note $1 --pr URL --pr-state URL merged and add it again; if this card only checks or answers something, do not link the PR here: find the card that made the change, or create one with task add, and add that. If you do not know the PR address, ask the person and do not make one up",
  ],
  [
    /^(.+) 문서에 v(\d+) 판이 없습니다\. 최신 판은 v(\d+)입니다$/,
    "Document $1 has no version v$2. The latest is v$3",
  ],
  [
    /^배포 순서가 제자리로 돌아옵니다: (.+?)\. 화살표를 적은 곳: (.+?)\. 업무별 사유: ([\s\S]+)\. 아무것도 바꾸지 않았습니다\. 화살표마다 어기면 깨지는 것을 견줘, 어느 화살표를 뺄지 논의해 정하세요$/,
    (_, loop, places, reasons) =>
      `The deploy order comes back to where it started: ${loop}. Where each arrow was written: ${places}. Reason of each Work: ${reasons === "없음" ? "none" : reasons.replace(/사유 없음/g, "no reason")}. Nothing was changed. Weigh what breaks if each arrow is not kept, and decide together which arrow to drop`,
  ],
  [
    /^(.+)에서 실행할 스크립트를 찾을 수 없습니다$/,
    "No script to run found in $1",
  ],
  [
    /^배포됨으로 표시하지 않은 항목 (\d+)개가 있습니다$/,
    "$1 items are not marked as deployed",
  ],
  [
    /^다른 AI가 답하지 못했습니다 \(종료 (.+?)\): ([\s\S]*)$/,
    "The other AI could not answer (exit $1): $2",
  ],
  [
    /^(\S+) CLI가 이 컴퓨터에 없습니다\. 터미널에서 아래 줄로 설치하고 Jipsa를 다시 여세요\.\n(.*)\n이미 설치했다면 터미널에서 '([\w.]+) \1'로 나온 폴더가 PATH에 있는지 확인하세요\. 찾아본 곳: ([\s\S]*), PATH의 폴더 (\d+)곳$/,
    "$1 CLI is not on this computer. Install it with the line below in a terminal, then reopen Jipsa.\n$2\nIf it is already installed, check that the folder shown by '$3 $1' in a terminal is on PATH. Searched: $4 and $5 folders on PATH",
  ],
  [
    /^스토리 #(\d+)은 배포에 직접 넣지 않습니다\. 이번 배포에 나가는 카드를 하나씩 넣으세요\. 카드를 넣으면 스토리도 그 배포에 함께 보입니다$/,
    "Story #$1 does not go into a deploy directly. Add each card that ships in this deploy; once a card is in, its Story shows in that deploy too",
  ],
  [
    new RegExp(
      String.raw`^서비스가 다 나가지 않은 항목 (\d+)개가 있습니다\. 나간 서비스는 ${cliPattern} deploy mark "(.*)" 서비스 deployed로 표시하고, 이번에 안 나가는 항목이 있으면 사람에게 확인받은 답을 --confirmed에 적어 닫으세요$`,
    ),
    `$1 items still have services that have not gone out. Mark each service that went out with ${cliName} deploy mark "$2" service deployed; if some items are not shipping this time, close with the answer the person confirmed in --confirmed`,
  ],
  [
    /^채택하거나 채택된 판을 바꾸려면 대화에서 사람에게 묻고, 받은 답을 넣어 다시 기록하세요: (.+)\. 고칠 내용이 있으면 새 판으로 저장하세요$/,
    "To adopt a version or change the adopted one, ask the person in the conversation and record again with their answer: $1. If something needs fixing, save it as a new version",
  ],
  [
    new RegExp(
      String.raw`^닫힌 배포입니다: (.+)\. 여기에 넣으려면 ${cliPattern} deploy reopen "(.+)"으로 다시 열고, 새 배포면 다른 이름을 쓰세요$`,
    ),
    `Deploy is closed: $1. To add to it, reopen it with ${cliName} deploy reopen "$2"; for a new deploy, use another name`,
  ],
  [/^이미 열린 배포입니다: (.+)$/, "Deploy is already open: $1"],
  [
    /^--(\S+) 뒤에는 완료 조건 번호\(1부터\)와 그 답을 적으세요: (.*)$/,
    "After --$1, write the acceptance criterion number (from 1) and its answer: $2",
  ],
  [
    /^스토리 #(\d+)에는 머지 커밋\((\S+)\)과 배포 노트\((\S+)\)를 적지 않습니다\. 배포에는 카드만 들어가니 그 변경을 머지한 카드에 적으세요\. 카드를 배포에 넣으면 스토리도 그 배포에 함께 보입니다$/,
    "Story #$1 takes no merge commits ($2) or deploy notes ($3). Only cards go into a deploy, so write them on the card that merged the change. Once a card is in a deploy, its Story shows in that deploy too",
  ],
  [/^카드에 없는 PR입니다: (.+)$/, "This PR is not on the card: $1"],
  [
    /^카드에 없는 PR입니다\. --pr로 먼저 붙이세요: (.+)$/,
    "This PR is not on the card. Attach it with --pr first: $1",
  ],
  [
    /^카드에 없는 참고자료입니다: (.+)$/,
    "This reference is not on the card: $1",
  ],
  [
    /^관련 Task에 없는 번호입니다: (.+)$/,
    "This number is not among the related Tasks: $1",
  ],
  [
    /^★ 카드의 완료 조건은 대화에서 사람에게 바꿔도 되는지 묻고, 받은 답을 넣어 다시 고치세요: (.+)$/,
    "Ask the person in the conversation whether the acceptance criteria of a ★ card may change, then edit them again with their answer: $1",
  ],
  [
    /^체크리스트 (\S+)번이 없습니다\. task (\d+)로 목록을 확인하세요$/,
    "Checklist item $1 does not exist. Check the list with task $2",
  ],
  [
    /^답이 없는 질문이 (\d+)개입니다\. (\S+) K로 답할 질문을 고르세요\(K는 질문 순서, 1부터\)$/,
    "$1 questions have no answer. Pick the question to answer with $2 K (K is the question's position, from 1)",
  ],
  [
    /^답할 질문이 없습니다\. task (\d+)의 replies를 확인하세요$/,
    "There is no question to answer. Check replies in task $1",
  ],
  [
    new RegExp(
      String.raw`^--story에는 받는 업무\((.+)\)의 스토리 번호를 적으세요\. 그 업무에 #(\d+)이 없습니다\. ${cliPattern} board --work "(.*)"로 확인하세요$`,
    ),
    `Give --story a Story number from the receiving Work ($1). That Work has no #$2. Check with ${cliName} board --work "$3"`,
  ],
  [
    /^★ Task는 대화에서 사람에게 넘겨도 되는지 묻고, 받은 답을 넣어 다시 넘기세요: (.+)$/,
    "Ask the person in the conversation whether a ★ Task may be sent, then send it again with their answer: $1",
  ],
  [
    /^업무를 찾을 수 없습니다: (.*)\. 진행 중인 업무: ([\s\S]*)$/,
    "Work not found: $1. Works in progress: $2",
  ],
  [
    new RegExp(
      String.raw`^실행 중으로 보이는 서브에이전트에 (.+)이\(가\) 없습니다\. ${cliPattern} agent list로 확인하세요$`,
    ),
    `No subagent that looks running is named $1. Check with ${cliName} agent list`,
  ],
  [
    /^이 데이터는 더 새 버전의 Jipsa가 DB v(\d+)로 올렸습니다\. 이 앱은 v(\d+)까지 엽니다\. 새 버전을 다시 설치하세요(?:\. 올리기 전 데이터는 ([\s\S]+)에 있습니다)?$/,
    (_, stored, schema, before) =>
      `A newer version of Jipsa upgraded this data to DB v${stored}. This app opens up to v${schema}. Install the new version again` +
      (before ? `. The data from before the upgrade is in ${before}` : ""),
  ],
  [
    new RegExp(
      String.raw`^다른 대화가 이 문서를 v(\d+)로 저장했습니다\. 이 대화가 읽은 판은 v(\d+)입니다\. ${cliPattern} read (\S+)로 최신 판을 읽고 바뀐 부분을 합친 뒤 다시 저장하세요$`,
    ),
    `Another conversation saved this document as v$1. This conversation read v$2. Read the latest version with ${cliName} read $3, merge the changes, then save again`,
  ],
  [
    new RegExp(
      String.raw`^이 대화는 이 문서의 최신 판\(v(\d+)\)을 읽지 않았습니다\. ${cliPattern} read (\S+)로 읽고 바뀐 부분을 합친 뒤 저장하세요$`,
    ),
    `This conversation has not read the latest version (v$1) of this document. Read it with ${cliName} read $2, merge the changes, then save`,
  ],
  [
    /^닫힌 Task는 사람만 다시 엽니다\. 남은 일이 있으면 이 Task에 이어 새로 올리세요: (.+)$/,
    (_, command) =>
      "Only the person reopens a closed Task. If work remains, add a new Task that follows this one: " +
      command.replace('"요약"', '"summary"'),
  ],
  [
    /^review는 ★ Task만 받습니다\. 묻지 말고 닫으세요: (.+)\. 사람의 확인이 필요하다고 판단하면 (.+)로 표시한 뒤 올리세요$/,
    "Only ★ Tasks go to review. Close it without asking: $1. If you judge it needs the person's check, mark it with $2, then move it to review",
  ],
  [
    /^(.+) 상태의 근거를 적으세요$/,
    (_, names) =>
      "Give evidence for these document states: " + englishStates(names),
  ],
  [
    /^체크리스트가 다 끝나지 않으면 (.+)로 둘 수 없습니다: ([\s\S]+)$/,
    (_, names, items) =>
      "Cannot move to " +
      englishStates(names) +
      " until the checklist is finished: " +
      items,
  ],
  [
    /^하위 Task가 남아 있으면 (.+)로 둘 수 없습니다: ([\s\S]+)$/,
    (_, names, items) =>
      "Cannot move to " +
      englishStates(names) +
      " while child Tasks are open: " +
      items,
  ],
  [
    /^(.+)에는 실제로 확인한 근거가 필요합니다: (.+)$/,
    (_, names, example) =>
      englishStates(names, "conjunction") +
      " need evidence you actually checked: " +
      example,
  ],
  [
    /^★ 카드는 대화에서 사람에게 닫아도 되는지 묻고, 받은 답을 넣어 다시 옮기세요: (.+)\. 답을 기다리는 동안은 review로 올리세요: (.+)$/,
    "Ask the person in the conversation whether a ★ card may be closed, then move it again with their answer: $1. While waiting for the answer, move it to review: $2",
  ],
  [
    /^이 카드는 사람이 닫으라고 할 때만 닫습니다\. 닫으라는 말을 들었으면 그 말을 넣어 다시 옮기세요: (.+)$/,
    "Close this card only when the person tells you to. Include their answer and move it again: $1",
  ],
  [
    /^리뷰 카드는 사람이 닫으라고 할 때만 닫습니다\. approve를 줬으면 (.+) approved만 적어 두고, 닫으라는 말을 들었으면 그 말을 넣어 다시 옮기세요: (.+)$/,
    "Close a review card only when the person tells you to. If you approved, only write $1 approved; once told to close it, move it again with those words: $2",
  ],
  [
    /^★ 카드는 대화에서 사람에게 취소해도 되는지 묻고, 받은 답을 넣어 다시 옮기세요: (.+)$/,
    "Ask the person in the conversation whether a ★ card may be cancelled, then move it again with their answer: $1",
  ],
  [/^한 일을 적으세요: (.+)$/, "Write what you did: $1"],
  [
    /^완료 조건 (\d+)번의 답이 없습니다\. (.+) 중 하나로 적으세요$/,
    "Acceptance criterion $1 has no answer. Write it with one of: $2",
  ],
  [
    /^어딜 보면 알 수 있는지 적으세요: (.+)$/,
    "Write where to look to see it: $1",
  ],
  [
    /^완료 조건 ([\d, ]+)번의 답이 --met이 아니라 완료할 수 없습니다\. 확인했으면 (.+)로 고치고, 조건이 바뀌었으면 (.+)로 고친 뒤 다시 답하세요\. 사람 판단이 필요하면 (\S+) yes로 표시하고 review로 올리세요$/,
    (_, lines, met, criteria, important) =>
      `Cannot finish: the answer to acceptance criteria ${lines} is not --met. If you checked it, change it with ${met.replace('"확인한 방식과 결과"', '"how you checked it and the result"')}; if the criteria changed, edit them with ${criteria}, then answer again. If it needs the person's judgment, mark it with ${important} yes and move it to review`,
  ],
  [/^PR 상태는 (.+) 가운데 하나로 적으세요$/, "PR state must be one of $1"],
  [
    /^([^:]+): ([\s\S]+)$/,
    (match, prefix, rest) =>
      translations[prefix] ? translations[prefix] + ": " + rest : match,
  ],
];
export function english(value: string): string {
  if (translations[value]) return translations[value];
  const numbers = value.match(/\d+(?:[.,]\d+)*/g) ?? [],
    counted = translations[value.replace(/\d+(?:[.,]\d+)*/g, "{n}")];
  if (counted) return counted.replace(/\{n\}/g, () => numbers.shift()!);
  const [pattern, replacement] =
    patterns.find(([match]) => match.test(value)) ?? [];
  return pattern ? value.replace(pattern, replacement as string) : value;
}
