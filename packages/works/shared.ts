export const workTitleMaxLength = 120;
export const workBriefMaxLength = 20000;
export const workReferencesMax = 30;
export const workStatuses = ["active", "paused", "done"] as const;
export type WorkStatus = (typeof workStatuses)[number];
export const workStatusNames: Record<WorkStatus, string> = {
  active: "진행 중",
  paused: "보류",
  done: "완료",
};
export const workStatusRules: Record<
  WorkStatus,
  { away: boolean; pickable: boolean; group: "paused" | "completed" | null }
> = {
  active: { away: false, pickable: true, group: null },
  paused: { away: true, pickable: true, group: "paused" },
  done: { away: true, pickable: false, group: "completed" },
};
