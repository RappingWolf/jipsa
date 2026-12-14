import { error, exposeToScripts, listing } from "./common.js";
import { openDocument } from "./documents/index.js";
import { openWorkTask } from "./tasks/decisions.js";
import { documentLinkPattern } from "./packages/documents/shared.js";
import { taskLinkPattern } from "./packages/tasks/shared.js";
import { memoLinkPattern } from "./packages/memos/shared.js";
import { deployLinkPattern } from "./packages/deploys/shared.js";
import { openDeployView, refreshDeploys } from "./deploys/index.js";
import { openMemos } from "./memos/index.js";

export const linkQuotePairs = [
  ["<", ">"],
  ["`", "`"],
  ['"', '"'],
  ["'", "'"],
];
const quoteMarks = linkQuotePairs.map((pair) =>
  pair.map((mark) => mark.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")),
);
const opening = quoteMarks.map(([left]) => left).join("");
const closing = quoteMarks.map(([, right]) => right).join("");
const quoted = quoteMarks
  .map(([left, right]) => left + "[^" + left + right + "\\n]+" + right)
  .join("|");
const unquoted = "[^\\s" + opening + closing + "]";
const addressStart = "(?:https?|jipsa)://";
const address = addressStart + unquoted + "+";
export const linkPatterns = {
  openingQuote: new RegExp("[" + opening + "]"),
  closingQuote: new RegExp("[" + closing + "]"),
  quoted: new RegExp(quoted, "g"),
  markdownTitle: new RegExp("\\s+(?:" + quoted + ")$"),
  word: new RegExp(unquoted + "+", "g"),
  addressStart: new RegExp("^" + addressStart),
  address: new RegExp(address, "g"),
  trailingAddress: new RegExp(address + "$"),
  trailingPath: new RegExp("[\\\\/]" + unquoted + "*$"),
};

export const cardWords = "(?:Task|Story|태스크|스토리|카드)\\s?#?(\\d+)";
function namedWork(before) {
  const text = before.trimEnd();
  return (listing.works || [])
    .filter((w) => w.title && text.endsWith(w.title))
    .sort((a, b) => b.title.length - a.title.length)[0]?.id;
}
export function openLink(uri, sid, before = "") {
  const doc = documentLinkPattern.exec(uri),
    task = taskLinkPattern.exec(uri),
    card = new RegExp("^" + cardWords + "$", "i").exec(uri),
    work =
      (card && namedWork(before)) ||
      listing.sessions.find((s) => s.id === sid)?.work_id;
  const memo = memoLinkPattern.exec(uri),
    deploy = deployLinkPattern.exec(uri);
  if (doc) openDocument(doc[1]).catch(error);
  else if (deploy)
    refreshDeploys()
      .then(() => openDeployView(deploy[1]))
      .catch(error);
  else if (memo) openMemos({ note: memo[1] }).catch(error);
  else if (task && !(task[1] ?? work))
    error(Error("이 링크에는 업무가 없어 어느 카드인지 알 수 없습니다"));
  else if (task) openWorkTask(task[1] ?? work, Number(task[2])).catch(error);
  else if (card) {
    if (work) openWorkTask(work, Number(card[1])).catch(error);
  } else window.jipsa.open(uri, sid).catch(error);
}
exposeToScripts({ openLink }, {});
