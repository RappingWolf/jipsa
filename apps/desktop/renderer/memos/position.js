import { memoRatios } from "../packages/memos/shared.js";

export function memoPosition(layer, paper, left, top) {
  const fraction = (value, space) =>
    Math.min(1, Math.max(0, value / Math.max(1, space)));
  return {
    card_x: fraction(left, layer.clientWidth - paper.offsetWidth),
    card_y: fraction(top, layer.clientHeight - paper.offsetHeight),
  };
}
export function placeMemo(paper, { card_x: x, card_y: y }) {
  paper.classList.add("placed");
  // Older card notes stored both coordinates in pixels until their next drag.
  if (!memoRatios(x, y)) {
    paper.style.left = x + "px";
    paper.style.top = y + "px";
    return;
  }
  paper.style.left = x * 100 + "%";
  paper.style.top = y * 100 + "%";
  paper.style.translate = -x * 100 + "% " + -y * 100 + "%";
}
