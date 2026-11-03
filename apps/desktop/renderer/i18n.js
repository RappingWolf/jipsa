import { error, exposeToScripts } from "./common.js";
import { english, translations } from "./packages/contracts/shared.js";
export const uiLanguage = window.jipsa.language;
export const languageText = (ko, en) => (uiLanguage === "en" ? en : ko);
const remoteMethodError =
  /^Error invoking remote method '[^']+': (?:Error: )?([\s\S]*)$/;
export function t(value) {
  const remote = remoteMethodError.exec(value);
  if (remote) return t(remote[1]);
  return uiLanguage === "en" ? english(value) : value;
}
document.documentElement.lang = uiLanguage;
document.addEventListener("DOMContentLoaded", () => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (["SCRIPT", "STYLE", "TEXTAREA"].includes(node.parentElement.tagName))
      continue;
    const text = node.textContent.trim(),
      key = text.replace(/\s+/g, " ");
    if (translations[key])
      node.textContent = node.textContent.replace(text, t(key));
  }
  for (const element of document.body.querySelectorAll(
    "[title], [aria-label], [placeholder]",
  ))
    for (const name of ["title", "aria-label", "placeholder"]) {
      const key = element.getAttribute(name)?.trim().replace(/\s+/g, " ");
      if (key && translations[key]) element.setAttribute(name, t(key));
    }
  const language = document.getElementById("ui-language");
  if (!language) return;
  language.value = uiLanguage;
  language.onchange = async () => {
    try {
      await window.jipsa.setLanguage(language.value);
      location.reload();
    } catch (e) {
      error(e);
    }
  };
});
exposeToScripts({ languageText, t }, { uiLanguage: () => uiLanguage });
