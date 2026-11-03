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
export function servicesOf(items: OrderedItem[]) {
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
export function edgesOf(items: OrderedItem[], deploy = items) {
  const edges: { from: string; to: string }[] = [],
    known = new Set(servicesOf(deploy)),
    add = (from: string, to: string) => {
      if (
        from !== to &&
        known.has(from) &&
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
