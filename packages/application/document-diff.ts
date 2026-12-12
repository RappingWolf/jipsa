import {
  documentDiffLineMaxLength,
  documentDiffMaxCharacters,
  documentDiffMaxLines,
  documentDiffMaxRows,
} from "../documents";
export type DocumentDiffRow = {
  type: "equal" | "add" | "remove" | "skip";
  before: number | null;
  after: number | null;
  text: string;
  ending: "lf" | "crlf" | "none";
  omitted: number;
  changed?: [number, number];
};
export type DocumentDiff = {
  rows: DocumentDiffRow[];
  added: number | null;
  removed: number | null;
  before_lines: number;
  after_lines: number;
  coarse: boolean;
  limited: "line-limit" | "preview-limit" | null;
};
function lineCount(text: string) {
  if (!text) return 0;
  let count = 0,
    at = -1;
  while ((at = text.indexOf("\n", at + 1)) !== -1) count++;
  return count + (text.endsWith("\n") ? 0 : 1);
}
export function compareDocumentText(
  before: string,
  after: string,
): DocumentDiff {
  const result: DocumentDiff = {
    rows: [],
    added: 0,
    removed: 0,
    before_lines: lineCount(before),
    after_lines: lineCount(after),
    coarse: false,
    limited: null,
  };
  if (before === after) return result;
  if (
    Math.max(result.before_lines, result.after_lines) > documentDiffMaxLines
  ) {
    return { ...result, added: null, removed: null, limited: "line-limit" };
  }
  const left = before.match(/[^\n]*\n|[^\n]+$/g) || [],
    right = after.match(/[^\n]*\n|[^\n]+$/g) || [];
  let prefix = 0,
    suffix = 0;
  while (
    prefix < Math.min(left.length, right.length) &&
    left[prefix] === right[prefix]
  )
    prefix++;
  while (
    suffix < Math.min(left.length, right.length) - prefix &&
    left[left.length - suffix - 1] === right[right.length - suffix - 1]
  )
    suffix++;
  const n = left.length - prefix - suffix,
    m = right.length - prefix - suffix;
  const operations: {
    type: "equal" | "add" | "remove";
    before: number | null;
    after: number | null;
  }[] = [];
  const equal = (i: number, j: number) =>
    operations.push({ type: "equal", before: i, after: j });
  const remove = (i: number) => {
    operations.push({ type: "remove", before: i, after: null });
    result.removed!++;
  };
  const add = (j: number) => {
    operations.push({ type: "add", before: null, after: j });
    result.added!++;
  };
  for (let i = 0; i < prefix; i++) equal(i, i);
  if ((n + 1) * (m + 1) > 4000000) {
    result.coarse = true;
    for (let i = 0; i < n; i++) remove(prefix + i);
    for (let j = 0; j < m; j++) add(prefix + j);
  } else {
    const columns = m + 1,
      matrix = new Uint32Array((n + 1) * columns);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        matrix[i * columns + j] =
          left[prefix + i] === right[prefix + j]
            ? matrix[(i + 1) * columns + j + 1] + 1
            : Math.max(
                matrix[(i + 1) * columns + j],
                matrix[i * columns + j + 1],
              );
    let i = 0,
      j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && left[prefix + i] === right[prefix + j])
        equal(prefix + i++, prefix + j++);
      else if (
        i < n &&
        (j === m ||
          matrix[(i + 1) * columns + j] >= matrix[i * columns + j + 1])
      )
        remove(prefix + i++);
      else add(prefix + j++);
    }
  }
  for (let i = 0; i < suffix; i++)
    equal(left.length - suffix + i, right.length - suffix + i);
  const visible = new Uint8Array(operations.length);
  for (let i = 0; i < operations.length; i++)
    if (operations[i].type !== "equal")
      visible.fill(1, Math.max(0, i - 3), Math.min(operations.length, i + 4));
  let characters = 0;
  for (let i = 0; i < operations.length; i++) {
    if (
      result.rows.length >= documentDiffMaxRows ||
      characters >= documentDiffMaxCharacters
    ) {
      result.limited = "preview-limit";
      break;
    }
    const op = operations[i];
    if (!visible[i]) {
      let count = 1;
      while (i + 1 < operations.length && !visible[i + 1]) {
        count++;
        i++;
      }
      result.rows.push({
        type: "skip",
        before: null,
        after: null,
        text: "",
        ending: "none",
        omitted: count,
      });
      continue;
    }
    const raw = op.before !== null ? left[op.before] : right[op.after!];
    const ending = raw.endsWith("\r\n")
      ? "crlf"
      : raw.endsWith("\n")
        ? "lf"
        : "none";
    const text = raw.slice(
      0,
      raw.length - (ending === "crlf" ? 2 : ending === "lf" ? 1 : 0),
    );
    const clipped = text.slice(
      0,
      Math.min(
        documentDiffLineMaxLength,
        documentDiffMaxCharacters - characters,
      ),
    );
    characters += clipped.length;
    if (clipped.length < text.length) result.limited = "preview-limit";
    result.rows.push({
      type: op.type,
      before: op.before === null ? null : op.before + 1,
      after: op.after === null ? null : op.after + 1,
      text: clipped,
      ending,
      omitted: text.length - clipped.length,
    });
  }
  for (let i = 0; i < result.rows.length;) {
    let added = i;
    while (result.rows[added]?.type === "remove") added++;
    let end = added;
    while (result.rows[end]?.type === "add") end++;
    for (let k = 0; k < Math.min(added - i, end - added); k++)
      markChange(result.rows[i + k], result.rows[added + k]);
    i = Math.max(end, i + 1);
  }
  return result;
}
function markChange(before: DocumentDiffRow, after: DocumentDiffRow) {
  const a = before.text,
    b = after.text;
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  if (!start && !end) return;
  if (start && /[\uD800-\uDBFF]/.test(a[start - 1])) start--;
  if (end && /[\uDC00-\uDFFF]/.test(a[a.length - end])) end--;
  if (start < a.length - end) before.changed = [start, a.length - end];
  if (start < b.length - end) after.changed = [start, b.length - end];
}
