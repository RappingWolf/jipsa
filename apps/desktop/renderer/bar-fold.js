import { $ } from "./common.js";
import { t } from "./i18n.js";

const bar = document.querySelector(".conversation-bar"),
  strip = $("conversation-strip"),
  fold = $("conversation-fold");
function apply() {
  const folded = localStorage.getItem("jipsa.bar.folded") === "1";
  bar.toggleAttribute("hidden", folded);
  strip.hidden = !folded;
}
fold.title = t("이름·메뉴 줄 접기");
fold.ariaLabel = fold.title;
strip.title = t("이름·메뉴 줄 펼치기");
fold.onclick = () => {
  localStorage.setItem("jipsa.bar.folded", "1");
  apply();
};
strip.onclick = () => {
  localStorage.setItem("jipsa.bar.folded", "0");
  apply();
};
apply();
