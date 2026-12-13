export const documentKinds = {
  plan: "기획서",
  spec: "개발 Spec",
  report: "결과 보고서",
  code: "코드 변경 자료",
  review: "리뷰",
  test_log: "테스트 결과",
  goal: "목표",
};
export const documentKindRules: Record<
  keyof typeof documentKinds,
  { single: boolean }
> = {
  plan: { single: false },
  spec: { single: false },
  report: { single: false },
  code: { single: false },
  review: { single: false },
  test_log: { single: false },
  goal: { single: true },
};
export function documentSingle(kind: string) {
  return !!documentKindRules[kind as keyof typeof documentKinds]?.single;
}
export const documentStates = {
  draft: "작성 중",
  review: "검토 필요",
  ready: "작성 완료",
  adopted: "채택됨",
  superseded: "대체됨",
  obsolete: "폐기됨",
};
export const documentStartState: keyof typeof documentStates = "draft";
export const documentUnrecorded = "unrecorded";
export const documentStateRules: Record<
  keyof typeof documentStates,
  {
    retired: boolean;
    needsReason: boolean;
    needsPerson: boolean;
    quickFilter: boolean;
  }
> = {
  draft: {
    retired: false,
    needsReason: false,
    needsPerson: false,
    quickFilter: false,
  },
  review: {
    retired: false,
    needsReason: false,
    needsPerson: false,
    quickFilter: false,
  },
  ready: {
    retired: false,
    needsReason: true,
    needsPerson: false,
    quickFilter: false,
  },
  adopted: {
    retired: false,
    needsReason: false,
    needsPerson: true,
    quickFilter: true,
  },
  superseded: {
    retired: true,
    needsReason: true,
    needsPerson: false,
    quickFilter: false,
  },
  obsolete: {
    retired: true,
    needsReason: true,
    needsPerson: false,
    quickFilter: false,
  },
};
export const documentSendModes = {
  copy: { label: "사본 · 최신 판만 보냅니다", keepsSource: true },
  move: { label: "옮기기 · 모든 판·상태·메모를 옮깁니다", keepsSource: false },
} as const satisfies Record<string, { label: string; keepsSource: boolean }>;
export type DocumentSendMode = keyof typeof documentSendModes;
export const documentDefaultSendMode: DocumentSendMode = "copy";
export const documentStatusActors = {
  user: { label: "사용자", by: "", person: true },
  cli: { label: "AI·CLI", by: " · AI", person: false },
  unknown: { label: "이전 기록", by: "", person: false },
} as const satisfies Record<
  string,
  { label: string; by: string; person: boolean }
>;
export function documentRetired(status: string) {
  return !!documentStateRules[status as keyof typeof documentStates]?.retired;
}
export function documentSendable(doc: { kind: string }) {
  return !documentSingle(doc.kind);
}
export function isHtmlDocument(name: string) {
  return /\.html?$/i.test(name);
}
export function documentLink(id: string) {
  return "jipsa://doc/" + id;
}
export const documentLinkPattern = /^jipsa:\/\/doc\/([0-9a-f-]+)$/i;
export function linkInText(run: string) {
  const card = /^jipsa:\/\/[a-z]+\/[0-9a-f/-]*[0-9a-f]/i.exec(run)?.[0];
  if (card) return card;
  return linkEnd(
    /^[\w\-.~:/?#[\]@!$&'()*+,;=%\p{L}\p{N}]+/u.exec(run)?.[0] ?? run,
  );
}
export function linkEnd(link: string) {
  for (let before = ""; before !== link;) {
    before = link;
    link = link
      .replace(/[.,;:!?'*。，；！]+$/, "")
      .replace(/([A-Za-z0-9)\]}])[가-힣]+$/, "$1");
    const close = link.at(-1),
      open = close && "([{"[")]}".indexOf(close)];
    if (open && link.split(close).length > link.split(open).length)
      link = link.slice(0, -1);
  }
  return link;
}
export const documentMaxBytes = 8 * 1024 * 1024;
export const documentNoteMaxLength = 4000;
export const documentQuoteMaxLength = 2000;
export const documentEvidenceMaxLength = 4000;
export const documentFolderMaxLength = 40;
export const drawingSendMax = 40;
export const drawingsMax = 300;
export const drawingJsonMaxLength = 2_000_000;
export const drawingsLimit = `그림은 ${drawingsMax}개까지 저장합니다`;

export function drawingShortcut(event: KeyboardEvent, mac: boolean) {
  if (event.defaultPrevented || event.isComposing) return null;
  if (event.code === "KeyZ") return event.shiftKey ? "redo" : "undo";
  return !mac && event.code === "KeyY" ? "redo" : null;
}

export function drawingPayload(
  shapes: unknown,
): { json: string; count: number } | { error: string } {
  if (!Array.isArray(shapes) || shapes.length > drawingsMax)
    return { error: drawingsLimit };
  const json = JSON.stringify(shapes);
  if (json.length > drawingJsonMaxLength)
    return { error: "그림이 너무 큽니다" };
  return { json, count: shapes.length };
}

export const documentPurposeMaxLength = 120;
export const documentRefsMax = 30;
export const documentRefTitleMaxLength = 200;
export const documentNotesSendMax = 20;
export const documentDiffMaxLines = 100000;
export const documentDiffMaxRows = 2000;
export const documentDiffMaxCharacters = 256000;
export const documentDiffLineMaxLength = 4000;
export function documentFinder(root: () => Node, skip: string) {
  let ranges: Range[] = [],
    at = 0,
    last = "";
  return (query: string, step: number): [number, number] => {
    if (!step || query !== last) {
      const fold = (text: string) =>
          text
            .split("")
            .map((unit) =>
              unit.toLowerCase().length === 1 ? unit.toLowerCase() : unit,
            )
            .join(""),
        needle = fold(query),
        walk = document.createTreeWalker(root(), NodeFilter.SHOW_TEXT),
        nodes: Node[] = [],
        starts: number[] = [];
      let text = "",
        block: Element | null = null,
        k = 0;
      last = query;
      at = 0;
      ranges = [];
      for (let node = walk.nextNode(); needle && node; node = walk.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.closest(skip) || !parent.checkVisibility())
          continue;
        let box: Element = parent;
        while (
          box.parentElement &&
          /^(inline|contents)/.test(getComputedStyle(box).display)
        )
          box = box.parentElement;
        if (box !== block) text += "\n";
        block = box;
        nodes.push(node);
        starts.push(text.length);
        text += fold(node.nodeValue ?? "");
      }
      const place = (index: number): [Node, number] => {
        while (k + 1 < starts.length && starts[k + 1] <= index) k++;
        return [nodes[k], index - starts[k]];
      };
      for (
        let i = needle ? text.indexOf(needle) : -1;
        i >= 0;
        i = text.indexOf(needle, i + needle.length)
      ) {
        const range = document.createRange();
        range.setStart(...place(i));
        const [node, offset] = place(i + needle.length - 1);
        range.setEnd(node, offset + 1);
        ranges.push(range);
      }
    } else if (ranges.length) at = (at + step + ranges.length) % ranges.length;
    const marks = CSS.highlights as unknown as Map<string, Highlight>;
    const all = new Highlight();
    for (const range of ranges) (all as unknown as Set<Range>).add(range);
    marks.set("document-find", all);
    marks.set("document-find-now", new Highlight(...ranges.slice(at, at + 1)));
    ranges[at]?.startContainer.parentElement?.scrollIntoView({
      block: "center",
    });
    return [ranges.length ? at + 1 : 0, ranges.length];
  };
}
