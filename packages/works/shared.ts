export const workStatuses = ["active", "paused", "done"] as const;
export type WorkStatus = (typeof workStatuses)[number];
export const workStatusNames: Record<WorkStatus, string> = {
  active: "진행 중",
  paused: "보류",
  done: "완료",
};
