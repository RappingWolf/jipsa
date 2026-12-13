import { button, element, error, marked, rpc } from "../common.js";
import { markdownLineText } from "../documents/markdown.js";
import { t } from "../i18n.js";
import {
  conversationFindQuery,
  findQueryMaxLength,
} from "../packages/activity/shared.js";
import { clockTime, shortTime } from "../time.js";

const speakers = {
    user: { name: "내 질문", text: (text) => text },
    ai: {
      name: "AI",
      text: (text) => text.split(/\r?\n/).map(markdownLineText).join("\n"),
    },
  },
  enough = 8;
const shownText = (message) => speakers[message.who].text(message.text);
function around(text, needle) {
  const at = text.toLowerCase().indexOf(needle),
    start = Math.max(0, at - 40),
    end = Math.min(text.length, at + needle.length + 90);
  return (
    (start ? "…" : "") +
    text.slice(start, end).replace(/\s+/g, " ") +
    (end < text.length ? "…" : "")
  );
}
export function conversationFind(term, session) {
  const panel = element("div", undefined, "conversation-find"),
    bar = element("div", undefined, "conversation-find-bar"),
    input = element("input"),
    count = element("small"),
    list = element("div", undefined, "conversation-find-list"),
    foot = element("div", undefined, "conversation-find-foot"),
    close = () => {
      panel.hidden = true;
      term.focus();
    };
  let asked = 0,
    query = "",
    needle = "",
    hits = [],
    next = null,
    busy = false,
    opened = null,
    timer = 0;
  panel.hidden = true;
  panel.onmousedown = (event) => event.stopPropagation();
  input.maxLength = findQueryMaxLength;
  input.placeholder = t("대화에서 찾기");
  input.setAttribute("aria-label", input.placeholder);
  bar.append(input, count, button("×", close, "conversation-find-close"));
  bar.lastChild.title = t("닫기") + " · Esc";
  panel.append(bar, list, foot);
  function draw() {
    count.textContent = !needle
      ? ""
      : busy && !hits.length
        ? t("찾는 중")
        : hits.length
          ? hits.length + t("곳") + " · " + t("최근부터")
          : t("없습니다");
    const toggle = (i) => {
      opened = opened === i ? null : i;
      draw();
      list
        .querySelectorAll(
          ".conversation-find-hit, .conversation-find-open-head",
        )
        [i]?.focus();
    };
    list.replaceChildren(
      ...hits.map((hit, i) => {
        const head = element("small");
        head.append(
          element("b", t(speakers[hit.who].name)),
          element("span", hit.at ? shortTime(hit.at) : ""),
          element(
            "span",
            opened === i
              ? t("그즈음 대화")
              : hit.count > 1
                ? hit.count + t("곳")
                : "",
          ),
        );
        if (opened !== i) {
          const row = button("", () => toggle(i), "conversation-find-hit");
          row.setAttribute("aria-expanded", "false");
          row.append(
            head,
            marked(element("span"), around(shownText(hit), needle), needle),
          );
          return row;
        }
        const open = element("div", undefined, "conversation-find-open"),
          top = button("", () => toggle(i), "conversation-find-open-head"),
          said = (message, here) => {
            const line = element(
              "div",
              undefined,
              "conversation-find-said" + (here ? " here" : ""),
            );
            line.append(
              element(
                "small",
                t(speakers[message.who].name) +
                  (message.at ? " · " + clockTime(message.at) : ""),
              ),
              here
                ? marked(element("p"), shownText(message), needle)
                : element("p", shownText(message)),
            );
            return line;
          };
        top.setAttribute("aria-expanded", "true");
        top.append(head);
        open.append(
          top,
          ...(hit.before ? [said(hit.before)] : []),
          said(hit, true),
          ...(hit.after ? [said(hit.after)] : []),
        );
        if (hit.at)
          open.append(
            button(
              t("기보에서 보기") + " ↗",
              () => window.jipsa.openStepBoard(session(), hit.at).catch(error),
              "conversation-find-board",
            ),
          );
        return open;
      }),
    );
    const more = button(
      t("더 이전 대화에서 찾기"),
      () => search(false).catch(error),
      "conversation-find-more",
    );
    more.disabled = busy;
    foot.replaceChildren(
      ...(!needle
        ? []
        : next !== null
          ? [more]
          : [element("small", t("대화의 처음까지 찾았습니다"))]),
    );
  }
  async function search(fresh) {
    const mine = ++asked;
    if (fresh) {
      query = conversationFindQuery(input.value);
      needle = query.toLowerCase();
      busy = false;
      hits = [];
      next = null;
      opened = null;
    }
    if (!needle) return draw();
    const want = hits.length + enough;
    busy = true;
    draw();
    try {
      for (let more = true; more; more = next !== null && hits.length < want) {
        const found = await rpc("activity_find", {
          session: session(),
          query,
          before: fresh && !hits.length && next === null ? null : next,
        });
        if (mine !== asked) return;
        hits.push(...found.hits);
        next = found.next;
        fresh = false;
      }
    } finally {
      if (mine === asked) {
        busy = false;
        draw();
      }
    }
  }
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => search(true).catch(error), 250);
  };
  input.onkeydown = (event) => {
    if (event.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    clearTimeout(timer);
    search(true).catch(error);
  };
  panel.onkeydown = (event) => {
    if (event.key === "Escape" && !event.isComposing) close();
  };
  term.element.after(panel);
  return {
    open() {
      panel.hidden = false;
      input.focus();
      input.select();
      draw();
    },
    dispose() {
      ++asked;
      clearTimeout(timer);
      panel.remove();
    },
  };
}
