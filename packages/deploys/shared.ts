export const deployStates = [
  "pending",
  "deployed",
  "delayed",
  "rolled_back",
] as const;
export type DeployState = (typeof deployStates)[number];
export type DeployItemState = DeployState | "partial";
export const deployStateNames: Record<DeployItemState, [string, string]> = {
  pending: ["배포 전", "Not deployed"],
  partial: ["배포 중", "Deploying"],
  deployed: ["배포됨", "Deployed"],
  delayed: ["지연됨", "Delayed"],
  rolled_back: ["롤백", "Rolled back"],
};
export const deployStateRules: Record<
  DeployItemState,
  { column: DeployItemState; mark: boolean; track: number }
> = {
  pending: { column: "pending", mark: false, track: 1 },
  partial: { column: "partial", mark: false, track: 1 },
  deployed: { column: "deployed", mark: false, track: 0 },
  delayed: { column: "delayed", mark: true, track: 2 },
  rolled_back: { column: "delayed", mark: true, track: 3 },
};
export function deployWaiting(item: { state: DeployItemState }) {
  return item.state === "pending" || item.state === "partial";
}
export function deployItemsState(
  items: { state: DeployItemState }[],
): DeployItemState {
  const states = items.map((item) => item.state);
  if (states.length && states.every((state) => state === "deployed"))
    return "deployed";
  if (states.includes("rolled_back")) return "rolled_back";
  if (states.includes("delayed")) return "delayed";
  return states.every((state) => state === "pending") ? "pending" : "partial";
}
export interface OrderedItem {
  work_id: string;
  services: { service: string; step: number | null; after?: string[] }[];
}
export function servicesOf(items: Pick<OrderedItem, "services">[]) {
  return [
    ...new Set(
      items.flatMap((item) => item.services.map((service) => service.service)),
    ),
  ];
}
function levelsOf(item: OrderedItem) {
  const steps = new Map<number, string[]>();
  for (const { service, step } of item.services)
    if (step !== null)
      steps.set(step, [...new Set([...(steps.get(step) || []), service])]);
  return [...steps].sort((a, b) => a[0] - b[0]).map(([, names]) => names);
}
export function afterOutside(
  items: Pick<OrderedItem, "services">[],
  deploy = items,
) {
  const known = servicesOf(deploy);
  return [
    ...new Set(
      items.flatMap((item) => item.services.flatMap((s) => s.after ?? [])),
    ),
  ].filter((name) => !known.includes(name));
}
export function edgesOf(items: OrderedItem[], deploy = items) {
  const edges: { from: string; to: string }[] = [],
    outside = afterOutside(items, deploy),
    add = (from: string, to: string) => {
      if (
        from !== to &&
        !outside.includes(from) &&
        !edges.some((e) => e.from === from && e.to === to)
      )
        edges.push({ from, to });
    };
  for (const item of items) {
    for (const { service, after } of item.services)
      for (const from of after ?? []) add(from, service);
    const levels = levelsOf(item);
    levels.slice(1).forEach((level, i) => {
      for (const from of levels[i]) for (const to of level) add(from, to);
    });
  }
  return edges;
}
export function deployEdges(items: OrderedItem[]) {
  return [...new Set(items.map((item) => item.work_id))].flatMap((work) =>
    edgesOf(
      items.filter((item) => item.work_id === work),
      items,
    ).map((edge) => ({ ...edge, work })),
  );
}
export function deployOrderRequest(
  name: string,
  edges: { from: string; to: string }[],
  why: string,
  fromPerson: boolean,
  translate = (text: string) => text,
) {
  const rule =
    '화살표마다 한 줄씩 "앞 → 뒤: 어기면 깨지는 것"을 jipsa deploy why "{name}" "사유"로 적어 주세요.';
  return (
    fromPerson
      ? [
          why
            ? '"{name}" 배포에서 이 업무의 배포 순서 선정 사유를 다시 봐 주세요. 지금 순서: {order}. 지금 사유: {why}. 카드와 코드에서 순서와 사유가 맞는지 확인해 주세요.'
            : '"{name}" 배포에서 이 업무의 배포 순서 선정 사유가 비어 있습니다. 지금 순서: {order}. 카드와 코드에서 왜 이 순서인지 확인해 주세요.',
          rule,
          "순서 자체가 틀렸으면 고치기 전에 알려 주세요.",
        ]
      : [
          why
            ? "이 업무의 배포 순서: {order}. 지금 사유: {why}. 사유에 빠진 화살표가 있을 때만:"
            : "이 업무의 배포 순서: {order}. 사유가 아직 없습니다.",
          rule,
        ]
  )
    .map(translate)
    .join(" ")
    .replaceAll("{name}", () => name)
    .replace("{order}", () =>
      edges.map((e) => e.from + " → " + e.to).join(", "),
    )
    .replace("{why}", () => why.replaceAll("\n", " / "));
}
export function looseDeployKey(number: number) {
  return "L" + number;
}
export const looseDeployKeyPattern = /^L([0-9]+)$/i;
export const deployLinkPattern = /^jipsa:\/\/deploy\/([0-9a-f-]{36})$/i;
export function deployLinkOf(id: string) {
  return "jipsa://deploy/" + id;
}
export const deployNameMaxLength = 60;
export const deployOrderReasonMaxLength = 1000;
export const deployLinkMaxLength = 500;
export const deployNoteMaxLength = 200;
export const prStateNames = {
  open: "Merge 전",
  approved: "Approved",
  merged: "Merge 됨",
  waiting: "배포 대기",
  out: "배포됨",
};
export const prStateOrder = Object.keys(prStateNames);
const reviewStateNames: Record<string, string> = {
  open: "Open",
  merged: "Merged",
};
export function prStateName(row: { state: string; review?: boolean }) {
  return (
    (row.review && reviewStateNames[row.state]) ||
    prStateNames[row.state as keyof typeof prStateNames]
  );
}
