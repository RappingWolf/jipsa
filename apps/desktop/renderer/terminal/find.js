import { button, element, error, marked, rpc } from "../common.js";
import { t } from "../i18n.js";
import { shortTime } from "../time.js";

const names = { user: "내 질문", ai: "AI" },
  enough = 8;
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
export function conversationFind(term, session, reveal) {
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
    needle = "",
    hits = [],
    next = null,
    busy = false,
    opened = null,
    timer = 0;
  panel.hidden = true;
  panel.onmousedown = (event) => event.stopPropagation();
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
    list.replaceChildren(
      ...hits.map((hit, i) => {
        const row = button(
            "",
            () => {
              if (reveal(hit.text, needle)) return (panel.hidden = true);
              if (hit.at)
                return window.jipsa
                  .openStepBoard(session(), hit.at)
                  .catch(error);
              opened = opened === i ? null : i;
              draw();
            },
            "conversation-find-hit",
          ),
          head = element("small");
        head.append(
          element("b", t(names[hit.who])),
          element("span", hit.at ? shortTime(hit.at) : ""),
          element("span", hit.count > 1 ? hit.count + t("곳") : ""),
        );
        row.append(head);
        row.setAttribute("aria-expanded", String(opened === i));
        if (opened !== i)
          row.append(marked(element("span"), around(hit.text, needle), needle));
        else
          row.append(
            marked(
              element("span", undefined, "conversation-find-text"),
              hit.text,
              needle,
            ),
          );
        return row;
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
      needle = input.value.trim().toLowerCase();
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
          query: needle,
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
    dispose: () => panel.remove(),
  };
}
