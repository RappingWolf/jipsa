import {
  commandKey,
  placeMove,
  placeMouseMove,
} from "../../../packages/contracts/shared";
import {
  documentFinder,
  drawingShortcut,
} from "../../../packages/documents/shared";

function drawingKeys(
  command: typeof commandKey,
  shortcut: typeof drawingShortcut,
  mac: boolean,
) {
  const { port1, port2 } = new MessageChannel();
  const send = port1.postMessage.bind(port1);
  parent.postMessage({ jipsaDrawingKeys: true }, "*", [port2]);
  window.addEventListener("keydown", (event) => {
    if (!event.isTrusted || !command(event, mac)) return;
    const action = shortcut(event, mac);
    if (
      !action ||
      event
        .composedPath()
        .some(
          (node) =>
            node instanceof Element &&
            node.matches("input,textarea,select,[contenteditable]"),
        )
    )
      return;
    event.preventDefault();
    send(action);
  });
  document.currentScript?.remove();
}

function insideDocument(
  finder: typeof documentFinder,
  command: typeof commandKey,
  keyMove: typeof placeMove,
  mouseMove: typeof placeMouseMove,
  mac: boolean,
) {
  const find = finder(() => document.body, "script, style");
  document.addEventListener("selectionchange", () =>
    parent.postMessage({ jipsaSelection: String(getSelection()).trim() }, "*"),
  );
  window.addEventListener("scroll", () =>
    parent.postMessage({ jipsaScroll: [scrollX, scrollY] }, "*"),
  );
  window.addEventListener("message", (event) => {
    if (event.source !== parent) return;
    const data = event.data;
    if (Array.isArray(data?.jipsaScrollTo))
      scrollTo(data.jipsaScrollTo[0], data.jipsaScrollTo[1]);
    if (data?.jipsaFindColors) {
      const { all, current, text } = data.jipsaFindColors;
      const style = document.documentElement.style;
      style.setProperty("--jipsa-find", all);
      style.setProperty("--jipsa-current", current);
      style.setProperty("--jipsa-current-text", text);
    }
    if (Array.isArray(data?.jipsaFind))
      parent.postMessage(
        { jipsaFound: find(data.jipsaFind[0], data.jipsaFind[1]) },
        "*",
      );
    if (data?.jipsaFindClear) find("", 0);
  });
  window.addEventListener("keydown", (event) => {
    if (command(event, mac) && event.code === "KeyF") {
      event.preventDefault();
      parent.postMessage({ jipsaFindOpen: true }, "*");
      return;
    }
    const move = keyMove(event, mac);
    if (move) {
      event.preventDefault();
      parent.postMessage({ jipsaMove: move }, "*");
    }
  });
  window.addEventListener("mouseup", (event) => {
    const move = mouseMove(event.button);
    if (move) parent.postMessage({ jipsaMove: move }, "*");
  });
  window.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const image = event.target.closest("img");
    if (image && !image.closest("a"))
      parent.postMessage(
        { jipsaImage: { src: image.currentSrc, alt: image.alt } },
        "*",
      );
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.getAttribute("href")?.startsWith("#")) return;
    event.preventDefault();
    parent.postMessage({ jipsaLink: link.href }, "*");
  });
}

export function documentFrame(mac: boolean, html: string) {
  // Keep the document mode and establish a private key channel before any page script runs.
  const keys = `<script>(${drawingKeys})(${commandKey},${drawingShortcut},${mac})</script>`;
  const page = html.replace(
    /^(?:\s|<!--[^<]*?-->|<!doctype\s+html\b[^>]*>|<(?:html|head)(?=[\s>])(?:[^<>"']|"[^"<]*"|'[^'<]*')*>)*/i,
    (start) => start + keys,
  );
  return `${page}<style>
 ::highlight(document-find){background-color:var(--jipsa-find)}
 ::highlight(document-find-now){background-color:var(--jipsa-current);color:var(--jipsa-current-text)}
 img:not(a img){cursor:zoom-in}
 </style>
 <script>(${insideDocument})(${documentFinder},${commandKey},${placeMove},${placeMouseMove},${mac})</script>`;
}
