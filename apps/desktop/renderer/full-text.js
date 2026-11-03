import { element } from "./common.js";

const label = element("div", undefined, "full-text");
let shown = null;
label.hidden = true;
document.body.append(label);
function cut(start) {
  for (
    let node = start, depth = 0;
    node instanceof Element && depth < 4;
    node = node.parentElement, depth++
  )
    if (
      node.scrollWidth > node.clientWidth + 1 &&
      getComputedStyle(node).textOverflow === "ellipsis"
    )
      return node;
  return null;
}
function hide() {
  shown = null;
  label.hidden = true;
}
document.addEventListener("mouseover", (event) => {
  const node = cut(event.target);
  if (node === shown) return;
  if (!node) return hide();
  const at = node.getBoundingClientRect(),
    style = getComputedStyle(node);
  shown = node;
  label.textContent = node.textContent;
  label.style.font = style.font;
  label.style.left = Math.max(4, at.left - 5) + "px";
  label.style.top = at.top - 3 + "px";
  label.style.minHeight = at.height + 6 + "px";
  label.style.maxWidth = innerWidth - Math.max(4, at.left - 5) - 8 + "px";
  label.hidden = false;
});
for (const type of ["mousedown", "keydown", "wheel", "scroll"])
  addEventListener(type, hide, true);
document.documentElement.addEventListener("mouseleave", hide);
