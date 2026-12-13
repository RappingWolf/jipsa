import {
  commandKey,
  placeMove,
  placeMouseMove,
} from "../../../packages/contracts/shared";
import { documentFinder } from "../../../packages/documents/shared";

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

export function documentFrame(mac: boolean) {
  return `<style>
 ::highlight(document-find){background-color:var(--jipsa-find)}
 ::highlight(document-find-now){background-color:var(--jipsa-current);color:var(--jipsa-current-text)}
 img:not(a img){cursor:zoom-in}
 </style>
 <script>(${insideDocument})(${documentFinder},${commandKey},${placeMove},${placeMouseMove},${mac})</script>`;
}
