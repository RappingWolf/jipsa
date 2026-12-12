export const documentKinds = {
  plan: "기획서",
  spec: "개발 Spec",
  report: "결과 보고서",
  code: "코드 변경 자료",
  review: "리뷰",
  test_log: "테스트 결과",
  goal: "목표",
};
export const documentStates = {
  draft: "작성 중",
  review: "검토 필요",
  ready: "작성 완료",
  adopted: "채택됨",
  superseded: "대체됨",
  obsolete: "폐기됨",
};
export const documentStateRules: Record<
  keyof typeof documentStates,
  { retired: boolean; needsReason: boolean; needsPerson: boolean }
> = {
  draft: { retired: false, needsReason: false, needsPerson: false },
  review: { retired: false, needsReason: false, needsPerson: false },
  ready: { retired: false, needsReason: true, needsPerson: false },
  adopted: { retired: false, needsReason: false, needsPerson: true },
  superseded: { retired: true, needsReason: true, needsPerson: false },
  obsolete: { retired: true, needsReason: true, needsPerson: false },
};
export const documentStatusActors = {
  user: "사용자",
  cli: "AI·CLI",
  unknown: "이전 기록",
};
export function documentRetired(status: string) {
  return !!documentStateRules[status as keyof typeof documentStates]?.retired;
}
export function documentSendable(doc: { kind: string }) {
  return doc.kind !== ("goal" satisfies keyof typeof documentKinds);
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
export const documentNoteMaxLength = 4000;
export const documentQuoteMaxLength = 2000;
export const documentEvidenceMaxLength = 4000;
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
