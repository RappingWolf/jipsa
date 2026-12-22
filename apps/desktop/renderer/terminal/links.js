import { element, error, exposeToScripts, mac } from "../common.js";
import { t } from "../i18n.js";
import { menuAt } from "../menu-at.js";
import { navigationAction } from "../navigation.js";
import { cardWords, linkPatterns, openLink } from "../links.js";
import { fileLocation, terminalLinkKey } from "../packages/terminal/shared.js";
import { isHtmlDocument, linkEnd } from "../packages/documents/shared.js";
import {
  jipsaLinkStart,
  jipsaLinkWhole,
} from "../packages/contracts/shared.js";

export function activateTerminalLink(event, uri, sid, before = "", fragment) {
  if (!terminalLinkKey(event)) return;
  if (!fragment) return openLink(uri, sid, before);
  window.jipsa
    .linkTarget(uri, sid, fragment)
    .then(({ path }) => openLink(path, sid))
    .catch(error);
}

function* quotedTargets(text) {
  for (const match of text.matchAll(linkPatterns.quoted)) {
    const target = match[0].slice(1, -1);
    if (!/\s\S*[a-z][a-z0-9+.-]*:\/\//i.test(target))
      yield { index: match.index + 1, text: target };
  }
}

const fileEnding = new RegExp("\\.[a-zA-Z0-9]{1,12}" + fileLocation + "?$");
function targetLike(target) {
  if (target.startsWith("//")) return false;
  return (
    jipsaLinkStart.test(target) ||
    /^(?:https?:\/\/|file:\/\/|\/|\.\.?\/|~\/|[A-Za-z]:[\\/])/.test(target) ||
    ((!/^[a-z][a-z0-9+.-]*:/i.test(target) ||
      /^[^/:]+:\d+(?::\d+)?$/.test(target)) &&
      (target.includes("/") || fileEnding.test(target)))
  );
}

const markdownTarget = /\]\(([^()\n]+)\)/g,
  cardTarget = new RegExp("(?<![A-Za-z])" + cardWords, "gi"),
  foundLinks = new Map();
export function terminalLinkMatches(text) {
  let found = foundLinks.get(text);
  if (!found) {
    if (foundLinks.size >= 2000) foundLinks.clear();
    foundLinks.set(text, (found = findLinks(text)));
  }
  return found;
}
function findLinks(text) {
  // Hide a Markdown title from every link scan without shifting later cells.
  text = text.replace(markdownTarget, (whole, body) =>
    ("](" + body.replace(linkPatterns.markdownTitle, "") + ")").padEnd(
      whole.length,
    ),
  );
  const matches = [];
  const add = (index, target) => {
    if (!targetLike(target)) return;
    if (
      matches.some(
        (entry) =>
          index >= entry.index && index < entry.index + entry.text.length,
      )
    )
      return;
    matches.push({ index, text: target });
  };
  for (const match of text.matchAll(cardTarget))
    matches.push({ index: match.index, text: match[0] });
  for (const target of quotedTargets(text)) add(target.index, target.text);
  for (const match of text.matchAll(markdownTarget))
    if (!linkPatterns.openingQuote.test(match[1][0]))
      add(match.index + 2, match[1]);
  for (const match of text.matchAll(linkPatterns.word)) {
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
    const glued = /^([^(/\\.]+)\((.+)\)$/.exec(linkEnd(target));
    if (glued) {
      index += glued[1].length + 1;
      target = glued[2];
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
    add(index, linkEnd(target));
  }
  return matches.sort((a, b) => a.index - b.index);
}

function rowEnd(line, trim) {
  let end = line.length;
  while (end > 0) {
    const cell = line.getCell(end - 1);
    if (!cell.getWidth() || (trim ? cell.getChars().trim() : cell.getChars()))
      break;
    end--;
  }
  return end;
}
function rowStart(buffer, y) {
  while (y > 0 && buffer.getLine(y).isWrapped) y--;
  return y;
}
function rowText(buffer, y) {
  let text = buffer.getLine(y).translateToString(true);
  while (buffer.getLine(++y)?.isWrapped)
    text += buffer.getLine(y).translateToString(true);
  return text.trimEnd();
}

// Look for both quotes through equally indented fragments. Stop after a screen
// of ambiguous rows so a long list never makes each link scan the scrollback.
function quotedAcross(term, top, bottom, above, below, prefix) {
  const buffer = term.buffer.active;
  let middle = "",
    fragments = 0;
  below = below.slice(prefix.length);
  while (!linkPatterns.openingQuote.test(above)) {
    if (
      !top ||
      !prefix ||
      !above.startsWith(prefix) ||
      fragments++ >= term.rows
    )
      return false;
    const part = above.slice(prefix.length);
    if (!/^\S+$/.test(part)) return false;
    middle = part + middle;
    top = rowStart(buffer, top - 1);
    above = rowText(buffer, top);
  }
  while (!linkPatterns.closingQuote.test(below)) {
    if (!/^\S+$/.test(below) || fragments++ >= term.rows) return false;
    middle += below;
    do bottom++;
    while (buffer.getLine(bottom)?.isWrapped);
    if (bottom >= buffer.length) return false;
    const next = rowText(buffer, bottom);
    if (!next.startsWith(prefix)) return false;
    below = next.slice(prefix.length);
  }
  for (const { index, text } of quotedTargets(above + middle + below))
    if (
      index < above.length &&
      index + text.length > above.length + middle.length &&
      targetLike(text)
    )
      return true;
  return false;
}

function openPathAcross(above, tail) {
  const path = /(?:^|\s)open\s+(\S+)$/.exec(above)?.[1];
  if (
    !path ||
    linkPatterns.openingQuote.test(path) ||
    linkPatterns.addressStart.test(path) ||
    !linkPatterns.trailingPath.test(path) ||
    !/^[\\/]?[\p{L}\p{N}_.-][\p{L}\p{N}_.\\/-]*$/u.test(tail) ||
    /^\.{1,2}[\\/]/.test(tail) ||
    (/[\\/]$/.test(path) && /^[\\/]/.test(tail))
  )
    return false;
  // A leading dot in a folder name is not a file extension.
  const name = path.split(/[\\/]/).at(-1);
  if (fileEnding.test(name.slice(1)))
    return /^[a-z]+$/i.test(tail) && isHtmlDocument(path + tail);
  return fileEnding.test(path + tail);
}

// A CLI may insert newlines before the right edge, and xterm may reflow
// either side of that break. Compare complete tokens, not the resized rows.
function continuedLink(term, y) {
  const buffer = term.buffer.active;
  let indent = 0;
  while (y > 0) {
    const below = rowText(buffer, y);
    const head = /^((?:\s*[│┃|▎▏▌])?\s+)(\S+)/.exec(below);
    const prefix = head?.[1] ?? "";
    const bottom = y,
      before = buffer.getLine(y - 1);
    y = rowStart(buffer, y - 1);
    const above = rowText(buffer, y);
    if (!indent && openPathAcross(above, below.slice(prefix.length)))
      return prefix.length;
    if (
      !indent &&
      (head || linkPatterns.closingQuote.test(below)) &&
      quotedAcross(term, y, bottom, above, below, prefix)
    )
      return prefix.length;
    if (!head) return null;
    const part = head[2];
    indent ||= prefix.length;
    if (
      !above ||
      linkPatterns.openingQuote.test(part[0]) ||
      /^(?:[-*+]$|\(|[a-z][a-z0-9+.-]*:\/\/|[A-Za-z]:[\\/]|\.{0,2}\/|~\/)/i.test(
        part,
      ) ||
      linkPatterns.closingQuote.test(above.at(-1)) ||
      /[)\]}]$/.test(above) ||
      jipsaLinkWhole.test(above)
    )
      return null;

    const url = linkPatterns.trailingAddress.exec(above)?.[0];
    if (url && jipsaLinkWhole.test(url + linkEnd(part))) return indent;
    const bracketed = /\([^\s)]*[\\/][^\s)]*$/.test(above) && /\)/.test(part);
    if (/^\d+[.)]$/.test(part) && !bracketed) return null;
    if (bracketed || (url && /[?&=]$/.test(url) && /^[\w%]/.test(part)))
      return indent;
    const split =
      /[\\/-]$/.test(above) &&
      (/[\\/=#?]|\.\w|-$/.test(part) || /^\d+$/.test(part));
    if (split && linkPatterns.trailingPath.test(above)) return indent;
    if (
      !split &&
      (!/^[\x21-\x7e]/.test(part) ||
        (/^[a-z]+$/i.test(part) && head[0].length < below.length) ||
        rowEnd(before, true) < term.cols - 8)
    )
      return null;
    if (url) return indent;
    if (!/^(?:\s*[│┃|▎▏▌])?\s+\S+$/.test(above)) return null;
  }
  return null;
}
export let terminalLinksForLine = (term, lineNumber, sid) => {
  const buffer = term.buffer.active;
  let first = lineNumber - 1;
  if (!buffer.getLine(first)) return [];
  const indents = new Map();
  const continues = (y) => {
    const indent = continuedLink(term, y);
    if (indent === null) return false;
    indents.set(y, indent);
    return true;
  };
  first = rowStart(buffer, first);
  while (first > 0 && continues(first)) first = rowStart(buffer, first - 1);
  let last = lineNumber - 1;
  const grow = () => {
    while (last + 1 < buffer.length && buffer.getLine(last + 1).isWrapped)
      last++;
  };
  grow();
  while (last + 1 < buffer.length && continues(last + 1)) {
    last++;
    grow();
  }
  let text = "";
  const cells = [];
  let partStart = 0,
    partEnd = Infinity;
  for (let y = first; y <= last; y++) {
    const line = buffer.getLine(y),
      indent = indents.get(y) ?? 0;
    // Give xterm the full target but only the clickable part between CLI
    // newlines. A single continuous range would also open on blank padding.
    if (indents.has(y)) {
      // Padding can span several physical rows after the terminal is narrowed.
      text = text.trimEnd();
      cells.length = text.length;
      if (y < lineNumber) partStart = cells.length;
      else partEnd = Math.min(partEnd, cells.length);
    }
    const end = rowEnd(line, false);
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
    const from = Math.max(partStart, match.index);
    const to = Math.min(partEnd, match.index + match.text.length);
    if (from >= to) return [];
    const range = {
      start: cells[from].start,
      end: cells[to - 1].end,
    };
    if (range.start.y > lineNumber || range.end.y < lineNumber) return [];
    // A slash at a CLI break can start a separate absolute path. Keep the
    // clicked fragment as a fallback without probing files during paint.
    const split = from > match.index ? from : to,
      fragment =
        indents.size &&
        /[\\/]/.test(text[split]) &&
        /(?:^|\s)open\s+$/.test(text.slice(0, match.index))
          ? text.slice(from, to)
          : undefined;
    return [
      {
        text: match.text,
        range,
        fragment,
        activate: (event, uri) =>
          activateTerminalLink(
            event,
            uri,
            sid,
            text.slice(0, match.index),
            fragment,
          ),
      },
    ];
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
          linkPatterns.addressStart.test(link.text) ||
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
      open = (label) => action(label, () => openLink(link.text, sid)),
      copy = (label, text) =>
        action(label, () => navigator.clipboard.writeText(text));
    if (linkPatterns.addressStart.test(link.text)) {
      open("열기");
      copy(
        link.text.startsWith("jipsa:") ? "링크 복사" : "주소 복사",
        link.text,
      );
      return menuAt(menu, event);
    }
    window.jipsa
      .linkTarget(link.text, sid, link.fragment)
      .then(({ path, folder }) => {
        if (link.fragment) link.text = path;
        const finder = mac ? "Finder" : "탐색기";
        if (folder)
          action(finder + "에서 열기", () =>
            window.jipsa.open(link.text, sid, false),
          );
        else {
          open("열기").append(
            element(
              "span",
              (mac ? "⌘" : "Ctrl") + " " + t("클릭"),
              "muted link-key",
            ),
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
  { attachTerminalLinks },
  { terminalLinksForLine: () => terminalLinksForLine },
  { terminalLinksForLine: (value) => (terminalLinksForLine = value) },
);
