import {
  calendarDate,
  commitHash,
  commitHashMaxLength,
  commitHashMinLength,
  fail,
  serviceNameMaxLength,
} from "../contracts";
import {
  DeployItemState,
  DeployState,
  OrderedItem,
  deployLinkMaxLength,
  deployNameMaxLength,
  deployStates,
  deployEdges,
} from "./shared";
export * from "./shared";

export interface DeployService {
  service: string;
  step: number | null;
  after?: string[];
  merge_commit: string | null;
}
export interface DeployItem {
  deploy_id: string;
  work_id: string;
  number: number;
  services: DeployService[];
  state: DeployItemState;
  deployed: number;
  updated: number;
  note: string;
  link: string;
}

export function deployName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) fail("배포 이름을 적으세요");
  if (name.length > deployNameMaxLength)
    fail(`배포 이름은 ${deployNameMaxLength}자 이내로 적으세요`);
  return name;
}

export function deployDate(value: unknown) {
  if (!calendarDate(value)) fail("배포 예정일은 2026-11-04처럼 적으세요");
  return value;
}

export function deployServices(input: unknown): DeployService[] {
  if (!Array.isArray(input) || !input.length)
    fail("배포할 서비스를 하나 이상 적으세요");
  const services = input.map((item) => {
    const service =
      typeof item?.service === "string" ? item.service.trim() : "";
    if (!service || service.length > serviceNameMaxLength)
      fail(`서비스 이름은 ${serviceNameMaxLength}자 이내로 적으세요`);
    const step = item.step ?? null;
    if (step !== null && (!Number.isSafeInteger(step) || step < 1))
      fail("단계 번호는 1 이상의 정수입니다");
    const after: string[] = [
      ...new Set<string>(
        (Array.isArray(item.after) ? item.after : []).map((name: unknown) =>
          String(name).trim(),
        ),
      ),
    ];
    if (
      after.some(
        (name) =>
          !name || name === service || name.length > serviceNameMaxLength,
      )
    )
      fail(
        `${service}보다 먼저 나갈 서비스 이름을 +로 이어 적으세요. 자기 자신은 적지 않습니다`,
      );
    if (after.length && step !== null)
      fail("단계 번호와 먼저 나갈 서비스를 함께 적을 수 없습니다");
    const merge_commit = item.merge_commit ?? null;
    if (merge_commit !== null && !commitHash.test(merge_commit))
      fail(
        `머지 커밋은 ${commitHashMinLength}~${commitHashMaxLength}자리 커밋 해시로 적으세요`,
      );
    return after.length
      ? { service, step, after, merge_commit }
      : { service, step, merge_commit };
  });
  for (const [i, { service }] of services.entries())
    if (services.findIndex((other) => other.service === service) !== i)
      fail(`${service}를 한 항목에 두 번 적었습니다`);
  return services;
}

export function serviceSpec(value: string) {
  const match = /^([^:@]+)(?::([^@]+))?(?:@(.+))?$/.exec(value.trim());
  if (!match)
    fail(
      "서비스는 이름[:먼저 나갈 서비스][@머지커밋]으로 쓰세요. 예: gateway:api@a91c0e2",
    );
  const order = match[2]?.trim();
  if (order !== undefined && /^[0-9]+$/.test(order))
    fail(
      "순서는 단계 번호 대신 먼저 나갈 서비스 이름으로 적으세요. 예: gateway:api@a91c0e2, 기다릴 것이 없으면 gateway@a91c0e2",
    );
  return {
    service: match[1],
    step: null,
    after: order === undefined ? [] : order.split("+"),
    merge_commit: match[3] ?? null,
  };
}

export function deployLink(value: unknown) {
  if (value === undefined || value === null || value === "") return "";
  if (
    typeof value !== "string" ||
    value.length > deployLinkMaxLength ||
    !/^https?:\/\/\S+$/.test(value)
  )
    fail(
      `링크는 http:// 또는 https://로 시작하는 ${deployLinkMaxLength}자 이내 주소로 적으세요`,
    );
  return value;
}

export function itemState(
  own: DeployState,
  services: DeployState[],
): DeployItemState {
  if (!services.length || own === "delayed" || own === "rolled_back")
    return own;
  if (services.every((state) => state === "deployed")) return "deployed";
  if (services.includes("rolled_back")) return "rolled_back";
  if (services.includes("delayed")) return "delayed";
  return services.includes("deployed") ? "partial" : "pending";
}

export function deployState(value: unknown): DeployState {
  if (!deployStates.includes(value as DeployState))
    fail("배포 항목 상태: " + deployStates.join(", "));
  return value as DeployState;
}

export function deployOrderLoop(items: OrderedItem[]) {
  const edges = deployEdges(items),
    clear = new Set<string>(),
    walk = (path: string[]): string[] | null => {
      const name = path.at(-1)!,
        seen = path.indexOf(name);
      if (seen < path.length - 1) return path.slice(seen);
      if (clear.has(name)) return null;
      for (const edge of edges)
        if (edge.from === name) {
          const loop = walk([...path, edge.to]);
          if (loop) return loop;
        }
      clear.add(name);
      return null;
    };
  for (const { from } of edges) {
    const loop = walk([from]);
    if (loop) return loop;
  }
  return null;
}
