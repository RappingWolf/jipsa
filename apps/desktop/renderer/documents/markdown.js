import { element, error, exposeToScripts } from "../common.js";
import { uiLanguage } from "../i18n.js";
import { linkInText } from "../packages/documents/shared.js";
import { taskLinksOf } from "../packages/tasks/shared.js";
let diagramScript = null,
  diagramCount = 0;
function drawDocumentDiagram(figure, source, details) {
  diagramScript ??= new Promise((resolve, reject) => {
    const script = element("script");
    script.src = "vendor/mermaid.min.js";
    script.onload = () => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: "neutral",
        fontFamily: getComputedStyle(document.body).fontFamily,
      });
      resolve();
    };
    script.onerror = reject;
    document.head.append(script);
  });
  diagramScript
    .then(() => mermaid.render("document-diagram-" + ++diagramCount, source))
    .then(({ svg }) => {
      figure.innerHTML = svg;
      const drawn = figure.querySelector("svg"),
        width = drawn.viewBox.baseVal.width;
      drawn.style.minWidth = Math.round(width * 0.75) + "px";
      figure.title =
        uiLanguage === "en" ? "Click to enlarge" : "눌러서 크게 보기";
      figure.onclick = () => enlargeDocumentDiagram(drawn, width);
    })
    .catch((e) => {
      const message = String(e?.message || e),
        lines = [...details.querySelectorAll(".document-code-line")],
        number = Math.min(
          Number(message.match(/line (\d+)/)?.[1]),
          lines.findLastIndex((line) => line.textContent.trim()) + 1,
        ),
        wrong = lines[number - 1];
      wrong?.classList.add("document-diagram-error-line");
      figure.replaceChildren(
        element(
          "p",
          (uiLanguage === "en"
            ? "Could not draw the diagram."
            : "그림을 그리지 못했습니다.") +
            (wrong
              ? (uiLanguage === "en"
                  ? ` Line ${number}: `
                  : ` ${number}번째 줄: `) + wrong.textContent.trim()
              : ""),
          "document-diagram-error",
        ),
        element("pre", message, "document-diagram-error-detail"),
      );
      details.open = true;
    });
}
function enlargeDocumentDiagram(svg, width) {
  const dialog = element("dialog", undefined, "document-diagram-dialog"),
    large = svg.cloneNode(true);
  large.style.minWidth = "";
  large.style.maxWidth = "none";
  large.style.width = width + "px";
  dialog.append(large);
  dialog.onclick = (event) => {
    const box = dialog.getBoundingClientRect();
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
export function openDocumentLink(href, work) {
  const open = /** @type {any} */ (window).openLink,
    link = taskLinksOf(href, work);
  if (open) open(link);
  else window.jipsa.open(link).catch(error);
}
function enlargeDocumentImage(src, alt) {
  const dialog = element("dialog", undefined, "document-image-dialog"),
    large = element("img");
  large.src = src;
  large.alt = alt;
  dialog.append(large);
  dialog.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
addEventListener("message", (event) => {
  const href = event.data?.jipsaLink,
    image = event.data?.jipsaImage,
    page = [...document.querySelectorAll(".document-html")].find(
      (box) => box.querySelector("iframe").contentWindow === event.source,
    );
  if (!navigator.userActivation.isActive || !page) return;
  if (typeof href === "string" && /^(?:https?|jipsa):\/\//.test(href))
    openDocumentLink(href, page.dataset.work);
  if (typeof image?.src === "string" && /^data:image\//.test(image.src))
    enlargeDocumentImage(image.src, String(image.alt ?? ""));
});
export function htmlDocument(work, d) {
  const box = element("div", undefined, "document-html");
  box.dataset.work = work;
  const page = element("iframe");
  page.setAttribute("sandbox", "allow-scripts");
  page.src = "jipsa-doc://doc/" + work + "/" + d.document_id + "/" + d.version;
  page.title = d.name;
  box.append(page);
  return box;
}
export function renderDocumentMarkdown(value, work) {
  const root = element("div", undefined, "document-reading");
  const emphasis = (tag, text) => {
    const node = element(tag);
    inline(node, text);
    return node;
  };
  const inline = (host, text) => {
    const tokens =
      /!\[([^\]]*)\]\(([^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(((?:https?|jipsa):\/\/[^\s)]+)\)|((?:https?|jipsa):\/\/[^\s<>]+)|\*\*\*([^*]+)\*\*\*|~~([^~]+)~~|\*(?!\s)([^*]+?)(?<!\s)\*|(?<![\p{L}\p{N}_])_(?!\s)([^_]+?)(?<!\s)_(?![\p{L}\p{N}_])/gu;
    let offset = 0;
    for (const match of text.matchAll(tokens)) {
      const bare = match[7] && linkInText(match[7]);
      host.append(document.createTextNode(text.slice(offset, match.index)));
      if (match[2]) {
        if (
          /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(
            match[2],
          ) &&
          match[2].length < 2000000
        ) {
          const img = element("img");
          img.alt = match[1];
          img.src = match[2];
          img.onclick = () => enlargeDocumentImage(img.src, img.alt);
          host.append(img);
        } else
          host.append(
            element(
              "span",
              (uiLanguage === "en"
                ? "Image not embedded: "
                : "이미지 미포함: ") + match[1],
            ),
          );
      } else if (match[6] || bare) {
        const href = match[6] || bare,
          link = element("a", match[5] || href, "document-link");
        link.href = href;
        link.onclick = (event) => {
          event.preventDefault();
          openDocumentLink(href, work);
        };
        host.append(link);
      } else if (match[8]) {
        const strong = element("strong");
        strong.append(emphasis("em", match[8]));
        host.append(strong);
      } else if (match[9]) host.append(emphasis("del", match[9]));
      else if (match[10] || match[11])
        host.append(emphasis("em", match[10] || match[11]));
      else if (match[3]) host.append(emphasis("strong", match[3]));
      else host.append(element("code", match[4]));
      offset = match.index + (bare || match[0]).length;
    }
    host.append(document.createTextNode(text.slice(offset)));
  };
  const lines = (value || "").split(/\r?\n/);
  let code = null,
    fence = "",
    lists = [],
    table = null,
    diagram = null;
  const markLine = (node, index) => {
    node.dataset.sourceLine = String(index + 1);
    return node;
  };
  const closeCode = () => {
    if (diagram)
      drawDocumentDiagram(diagram.figure, code.textContent, diagram.details);
    code = diagram = null;
  };
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (code) {
      if (
        marker &&
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !marker[2].trim()
      ) {
        closeCode();
        continue;
      }
      const node = markLine(
        element("span", line + "\n", "document-code-line"),
        index,
      );
      if (code.dataset.language === "diff") {
        if (line.startsWith("+")) node.classList.add("diff-add");
        else if (line.startsWith("-")) node.classList.add("diff-remove");
        else if (line.startsWith("@@")) node.classList.add("diff-hunk");
      }
      code.append(node);
      continue;
    }
    if (marker) {
      fence = marker[1];
      code = element("pre");
      code.dataset.language = marker[2].trim().split(/\s+/)[0].toLowerCase();
      if (code.dataset.language === "mermaid") {
        diagram = {
          figure: element("figure", undefined, "document-diagram"),
          details: element("details", undefined, "document-diagram-source"),
        };
        diagram.details.append(
          element(
            "summary",
            uiLanguage === "en" ? "Diagram source" : "그림 원문",
          ),
          code,
        );
        root.append(diagram.figure, diagram.details);
      } else root.append(code);
      lists = [];
      table = null;
      continue;
    }
    if (!line.trim()) {
      lists = [];
      table = null;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|\-]+\|\s*$/.test(line)) continue;
      if (!table) {
        const scroll = element("div", undefined, "document-table");
        table = element("table");
        scroll.append(table);
        root.append(scroll);
      }
      const row = markLine(element("tr"), index),
        first = !table.childElementCount;
      for (const cell of line.trim().slice(1, -1).split("|")) {
        const node = element(first ? "th" : "td");
        inline(node, cell.trim());
        row.append(node);
      }
      table.append(row);
      continue;
    }
    table = null;
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) {
      lists = [];
      root.append(markLine(element("hr"), index));
      continue;
    }
    const item = line.match(/^\s*(?:([-*])|([0-9]+)\.)\s+(.*)$/);
    if (item) {
      const tag = item[1] ? "ul" : "ol",
        depth = line.search(/\S/);
      while (lists.length && lists.at(-1).depth > depth) lists.pop();
      const top = lists.at(-1);
      if (!top || top.depth < depth || top.list.localName !== tag) {
        if (top?.depth === depth) lists.pop();
        const list = element(tag);
        if (item[2]) list.setAttribute("start", item[2]);
        (lists.at(-1)?.list.lastElementChild ?? root).append(list);
        lists.push({ depth, list });
      }
      const node = markLine(element("li"), index),
        todo = item[3].match(/^\[([ xX])\]\s+(.*)$/);
      if (todo) {
        const box = element("input");
        box.type = "checkbox";
        box.disabled = true;
        box.checked = todo[1] !== " ";
        node.className = "document-todo";
        node.append(box);
      }
      inline(node, todo ? todo[2] : item[3]);
      lists.at(-1).list.append(node);
      continue;
    }
    lists = [];
    const heading = line.match(/^(#{1,6})\s+(.*)$/),
      quote = line.match(/^ {0,3}> ?(.*)$/);
    const node = markLine(
      element(heading ? "h" + heading[1].length : quote ? "blockquote" : "p"),
      index,
    );
    inline(node, heading ? heading[2] : quote ? quote[1] : line);
    root.append(node);
  }
  if (code) closeCode();
  if (!value?.trim())
    root.append(
      element(
        "p",
        uiLanguage === "en"
          ? "No content yet."
          : "아직 작성된 내용이 없습니다.",
      ),
    );
  return root;
}
export function markdownLineText(line) {
  if (!line.trim()) return line;
  const root = renderDocumentMarkdown(line),
    cells = [...root.querySelectorAll("th, td")];
  return cells.length
    ? cells.map((cell) => cell.textContent).join(" | ")
    : root.textContent;
}
export function fillMarkdown(host, value, work) {
  const line = (node, last) =>
    Number(
      (node.dataset.sourceLine
        ? node
        : [...node.querySelectorAll("[data-source-line]")].at(last ? -1 : 0)
      )?.dataset.sourceLine,
    );
  host.classList.add("memo-md");
  host.replaceChildren(
    ...(value.trim() ? renderDocumentMarkdown(value, work).children : []),
  );
  [...host.children].forEach((node, i, all) =>
    node.classList.toggle(
      "memo-gap",
      i > 0 && line(node, false) - line(all[i - 1], true) > 1,
    ),
  );
}
exposeToScripts({ renderDocumentMarkdown }, {});
