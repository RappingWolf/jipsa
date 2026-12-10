import { element, error, exposeToScripts, listing, mac } from "../common.js";
import { t } from "../i18n.js";
import { menuAt } from "../menu-at.js";
import { navigationAction } from "../navigation.js";
import { openDocument } from "../documents/index.js";
import { openWorkTask } from "../tasks/decisions.js";
import { fileLocation } from "../packages/terminal/shared.js";
import { documentLinkPattern } from "../packages/documents/shared.js";
import { taskLinkPattern } from "../packages/tasks/shared.js";
import { memoLinkPattern } from "../packages/memos/shared.js";
import { deployLinkPattern } from "../packages/deploys/shared.js";
import { openDeployView, refreshDeploys } from "../deploys/index.js";
import { openMemos } from "../memos/index.js";
const cardWords = "(?:Task|Story|태스크|스토리|카드)\\s?#?(\\d+)";
function namedWork(before) {
  const text = before.trimEnd();
  return (listing.works || [])
    .filter((w) => w.title && text.endsWith(w.title))
    .sort((a, b) => b.title.length - a.title.length)[0]?.id;
}
export function activateTerminalLink(event, uri, sid, before = "") {
  if (!(event.metaKey || event.ctrlKey || event.altKey)) return;
  const doc = documentLinkPattern.exec(uri),
    task = taskLinkPattern.exec(uri),
    card = new RegExp("^" + cardWords + "$", "i").exec(uri),
    work =
      (card && namedWork(before)) ||
      listing.sessions.find((s) => s.id === sid)?.work_id;
  const memo = memoLinkPattern.exec(uri),
    deploy = deployLinkPattern.exec(uri);
  if (doc) openDocument(doc[1]).catch(error);
  else if (deploy)
    refreshDeploys()
      .then(() => openDeployView(deploy[1]))
      .catch(error);
  else if (memo) openMemos({ note: memo[1] }).catch(error);
  else if (task && !(task[1] ?? work))
    error(Error("이 링크에는 업무가 없어 어느 카드인지 알 수 없습니다"));
  else if (task) openWorkTask(task[1] ?? work, Number(task[2])).catch(error);
  else if (card) {
    if (work) openWorkTask(work, Number(card[1])).catch(error);
  } else window.jipsa.open(uri, sid).catch(error);
}

export function terminalLinkMatches(text) {
  const matches = [];
  const targetLike = (target) =>
    /^(?:https?:\/\/|file:\/\/|jipsa:\/\/(?:doc|task|memo|deploy)\/|\/|\.\.?\/|~\/|[A-Za-z]:[\\/])/.test(
      target,
    ) ||
    ((!/^[a-z][a-z0-9+.-]*:/i.test(target) ||
      /^[^/:]+:\d+(?::\d+)?$/.test(target)) &&
      new RegExp("(?:/|\\.[a-zA-Z0-9]{1,12}" + fileLocation + "?$)").test(
        target,
      ));
  const add = (index, target) => {
    if (!targetLike(target) || target.startsWith("//")) return;
    if (
      matches.some(
        (entry) =>
          index >= entry.index && index < entry.index + entry.text.length,
      )
    )
      return;
    matches.push({ index, text: target });
  };
  for (const match of text.matchAll(
    new RegExp("(?<![A-Za-z])" + cardWords, "gi"),
  ))
    matches.push({ index: match.index, text: match[0] });
  for (const match of text.matchAll(
    /<([^<>\n]+)>|`([^`\n]+)`|"([^"\n]+)"|'([^'\n]+)'/g,
  )) {
    const quoted = match[1] || match[2] || match[3] || match[4];
    if (!/\s\S*[a-z][a-z0-9+.-]*:\/\//i.test(quoted))
      add(match.index + 1, quoted);
  }
  for (const match of text.matchAll(/\]\(([^()<>\n]+)\)/g))
    add(match.index + 2, match[1]);
  for (const match of text.matchAll(/[^\s<>"'`]+/g)) {
    let target = match[0],
      index = match.index;
    const markdown = target.lastIndexOf("](");
    if (markdown >= 0) {
      index += markdown + 2;
      target = target.slice(markdown + 2);
    } else {
      const prefix = target.match(/^[([{]+/)?.[0] || "";
      index += prefix.length;
      target = target.slice(prefix.length);
    }
    const scheme = target.search(/[a-z][a-z0-9+.-]*:\/\//i);
    if (scheme > 0) {
      index += scheme;
      target = target.slice(scheme);
    }
    for (let i = 0; i < target.length; i++) {
      const close = { "(": ")", "[": "]", "{": "}" }[target[i]];
      if (close && !target.includes(close, i + 1)) {
        target = target.slice(0, i);
        break;
      }
    }
    target = target
      .replace(/[.,;:!。。，；！]+$/, "")
      .replace(/([A-Za-z0-9)\]}])[가-힣]+$/, "$1");
    for (const [open, close] of [
      ["(", ")"],
      ["[", "]"],
      ["{", "}"],
    ])
      while (
        target.endsWith(close) &&
        target.split(close).length > target.split(open).length
      )
        target = target.slice(0, -1);
    add(index, target);
  }
  return matches.sort((a, b) => a.index - b.index);
}

function continuedUrl(buffer, y, cols) {
  const line = buffer.getLine(y),
    before = buffer.getLine(y - 1);
  if (!line || !before || line.isWrapped) return 0;
  const head =
    /^((?:\s*[│┃|▎▏▌])?\s+)(?!(?:[-*+]|\d+[.)])\s)[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+(?:\s|$)/.exec(
      line.translateToString(true),
    );
  let end = before.length;
  while (
    end > 0 &&
    !before
      .getCell(end - 1)
      ?.getChars()
      .trim()
  )
    end--;
  const above = before.translateToString(true).trimEnd();
  return head &&
    end >= cols - 8 &&
    (/(?:https?|jipsa):\/\/[^\s<>"'`]+$/.test(above) ||
      (/^\s+[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(above) &&
        continuedUrl(buffer, y - 1, cols) > 0)) &&
    !/(?:jipsa:\/\/(?:doc|memo|deploy)\/[0-9a-f-]{36}|[)\]}])$/.test(above)
    ? head[1].length
    : 0;
}
export let terminalLinksForLine = (term, lineNumber, sid) => {
  const buffer = term.buffer.active;
  let first = lineNumber - 1;
  if (!buffer.getLine(first)) return [];
  const start = () => {
    while (first > 0 && buffer.getLine(first).isWrapped) first--;
  };
  start();
  while (first > 0 && continuedUrl(buffer, first, term.cols)) {
    first--;
    start();
  }
  let last = lineNumber - 1;
  const grow = () => {
    while (last + 1 < buffer.length && buffer.getLine(last + 1).isWrapped)
      last++;
  };
  grow();
  while (
    last + 1 < buffer.length &&
    continuedUrl(buffer, last + 1, term.cols)
  ) {
    last++;
    grow();
  }
  let text = "";
  const cells = [];
  for (let y = first; y <= last; y++) {
    const line = buffer.getLine(y),
      indent = y > first ? continuedUrl(buffer, y, term.cols) : 0;
    let end = line.length;
    while (end > 0 && !line.getCell(end - 1).getChars()) {
      if (line.getCell(end - 1).getWidth() === 0) break;
      end--;
    }
    if (y < last && continuedUrl(buffer, y + 1, term.cols))
      while (
        end > 0 &&
        !line
          .getCell(end - 1)
          .getChars()
          .trim()
      )
        end--;
    for (let x = indent; x < end; x++) {
      const cell = line.getCell(x);
      const width = cell.getWidth();
      if (!width) continue;
      const chars = cell.getChars() || " ";
      // A cell may contain wide, surrogate-pair or combining characters.
      for (let i = 0; i < chars.length; i++)
        cells.push({
          start: { x: x + 1, y: y + 1 },
          end: { x: x + width, y: y + 1 },
        });
      text += chars;
    }
  }
  return terminalLinkMatches(text).flatMap((match) => {
    const range = {
      start: cells[match.index].start,
      end: cells[match.index + match.text.length - 1].end,
    };
    return range.start.y <= lineNumber && range.end.y >= lineNumber
      ? [
          {
            text: match.text,
            range,
            activate: (event, uri) =>
              activateTerminalLink(event, uri, sid, text.slice(0, match.index)),
          },
        ]
      : [];
  });
};

function paintTerminalLinks(term) {
  let painted = [];
  const paint = () => {
    const buffer = term.buffer.active,
      cursor = buffer.baseY + buffer.cursorY,
      next = [];
    for (let y = buffer.viewportY; y < buffer.viewportY + term.rows; y++)
      for (const link of terminalLinksForLine(term, y + 1))
        if (
          /^(?:https?|jipsa):\/\//.test(link.text) ||
          new RegExp("^" + cardWords + "$", "i").test(link.text)
        ) {
          const x = link.range.start.y === y + 1 ? link.range.start.x : 1;
          const end = link.range.end.y === y + 1 ? link.range.end.x : term.cols;
          next.push({ y, x, width: end - x + 1 });
        }
    if (
      next.length === painted.length &&
      next.every(
        (p, i) =>
          p.y === painted[i].marker.line &&
          p.x === painted[i].x &&
          p.width === painted[i].width,
      )
    )
      return;
    for (const p of painted) p.marker.dispose();
    painted = next.map((p) => {
      const marker = term.registerMarker(p.y - cursor);
      term.registerDecoration({
        marker,
        x: p.x - 1,
        width: p.width,
        foregroundColor: term.options.theme.blue,
      });
      return { ...p, marker };
    });
  };
  let frame = 0;
  const schedule = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
  };
  term.onWriteParsed(schedule);
  term.onScroll(schedule);
  term.onResize(schedule);
}

export function attachTerminalLinks(term, sid) {
  paintTerminalLinks(term);
  return term.registerLinkProvider({
    provideLinks: (line, callback) =>
      callback(terminalLinksForLine(term, line, sid)),
  });
}
export function terminalLinkAt(term, sid, event) {
  const screen = term.element?.querySelector(".xterm-screen");
  if (!screen || event.ctrlKey) return null;
  const rect = screen.getBoundingClientRect(),
    x = Math.floor(((event.clientX - rect.left) * term.cols) / rect.width) + 1,
    y =
      Math.floor(((event.clientY - rect.top) * term.rows) / rect.height) +
      1 +
      term.buffer.active.viewportY;
  const link = terminalLinksForLine(term, y, sid).find(
    ({ range: { start, end } }) =>
      (y > start.y || x >= start.x) && (y < end.y || x <= end.x),
  );
  return link && !new RegExp("^" + cardWords + "$", "i").test(link.text)
    ? link
    : null;
}
export function terminalLinkMenu(term, sid) {
  return (event) => {
    const link = terminalLinkAt(term, sid, event);
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const menu = element("div", undefined, "session-menu navigation-menu");
    menu.setAttribute("popover", "auto");
    menu.setAttribute("role", "menu");
    menu.ontoggle = (e) => e.newState === "closed" && menu.remove();
    document.body.append(menu);
    const action = (label, run) => navigationAction(menu, t(label), run),
      open = (label) =>
        action(label, () => link.activate({ metaKey: true }, link.text)),
      copy = (label, text) =>
        action(label, () => navigator.clipboard.writeText(text));
    if (/^(?:https?|jipsa):\/\//.test(link.text)) {
      open("열기");
      copy(
        link.text.startsWith("jipsa:") ? "링크 복사" : "주소 복사",
        link.text,
      );
      return menuAt(menu, event);
    }
    window.jipsa
      .linkTarget(link.text, sid)
      .then(({ path, folder }) => {
        const finder = mac ? "Finder" : "탐색기";
        if (folder)
          action(finder + "에서 열기", () =>
            window.jipsa.open(link.text, sid, false),
          );
        else {
          open("열기").append(
            element("span", t(mac ? "⌘ 클릭" : "Ctrl 클릭"), "muted link-key"),
          );
          action(finder + "에서 보기", () =>
            window.jipsa.open(link.text, sid, true),
          );
        }
        copy("경로 복사", /^[/~]/.test(link.text) ? link.text : path);
        menuAt(menu, event);
      })
      .catch(error);
  };
}
exposeToScripts(
  { activateTerminalLink, attachTerminalLinks },
  { terminalLinksForLine: () => terminalLinksForLine },
  { terminalLinksForLine: (value) => (terminalLinksForLine = value) },
);
