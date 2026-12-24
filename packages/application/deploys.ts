import { randomUUID } from "node:crypto";
import {
  cliName,
  Data,
  expectVersion,
  fail,
  isPlainText,
  serviceName,
} from "../contracts";
import {
  afterOutside,
  DeployItem,
  deployDate,
  deployLink,
  deployName,
  deployLinkOf,
  deployOrderLoop,
  edgesOf,
  deployServices,
  deployNoteMaxLength,
  deployOrderReasonMaxLength,
  deployState,
  DeployState,
  deployWaiting,
  itemState,
  looseDeployKey,
  serviceSpec,
  servicesOf,
} from "../deploys";
import {
  PrState,
  WorkTask,
  boardOrder,
  prLinkStage,
  prLinkState,
  prStateOrder,
  pullOf,
  storiesOf,
  taskReviewsPr,
  taskText,
} from "../tasks";
import { awayWorks } from "./task-board";
import { WorkTasks } from "./work-tasks";
import { DocumentRepository, Repository } from "./ports";

export function forgetUnusedDeployParts(repo: Repository, deploy_id: string) {
  const items = repo.rows("deploy_items", { deploy_id }),
    used = items.flatMap((item) =>
      (JSON.parse(item.services_json) as DeployItem["services"]).map(
        (s) => s.service,
      ),
    );
  for (const { service } of repo.rows("deploy_services", { deploy_id }))
    if (!used.includes(service))
      repo.delete("deploy_services", { deploy_id, service });
  for (const { work_id } of repo.rows("deploy_orders", { deploy_id }))
    if (!items.some((item) => item.work_id === work_id))
      repo.delete("deploy_orders", { deploy_id, work_id });
}
const answer = (confirmed: unknown) =>
  typeof confirmed === "string" ? taskText(confirmed, "사람 확인") : "";

export class WorkDeploys {
  constructor(private repo: Repository & DocumentRepository) {}
  private open() {
    return this.repo
      .rows("deploys", { closed_at: null })
      .sort(
        (a, b) =>
          Number(a.planned_on === null) - Number(b.planned_on === null) ||
          String(a.planned_on).localeCompare(String(b.planned_on)) ||
          String(a.name).localeCompare(String(b.name)),
      );
  }
  private read(id: string) {
    const deploy =
      this.repo.rows("deploys", { id })[0] ??
      fail("배포를 찾을 수 없습니다", "DEPLOY_NOT_FOUND");
    if (deploy.closed_at !== null)
      fail("닫힌 배포입니다: " + deploy.name, "DEPLOY_CLOSED");
    return deploy;
  }
  private states(deploy_id: string) {
    return new Map<string, DeployState>(
      this.repo
        .rows("deploy_services", { deploy_id })
        .map((row) => [row.service, row.state]),
    );
  }
  private serviceStates(deploy_id: string, items: DeployItem[]) {
    const names = this.serviceNames(items);
    return Object.fromEntries(
      [...this.states(deploy_id)].filter(([service]) =>
        names.includes(service),
      ),
    );
  }
  private items(filter: Data = {}) {
    const states = new Map<string, Map<string, DeployState>>();
    return this.repo.rows("deploy_items", filter).map((row): DeployItem => {
      const { services_json, ...fields } = row,
        services: DeployItem["services"] = JSON.parse(services_json);
      if (!states.has(row.deploy_id))
        states.set(row.deploy_id, this.states(row.deploy_id));
      const of = services.map(
        ({ service }) => states.get(row.deploy_id)!.get(service) ?? "pending",
      );
      return {
        ...fields,
        services,
        state: itemState(row.state, of),
        deployed: of.filter((state) => state === "deployed").length,
      } as DeployItem;
    });
  }
  private serviceNames(items = this.items()) {
    return servicesOf(items).sort();
  }
  named(name: unknown): string {
    const open = deployName(name);
    return (
      this.repo.rows("deploys", { name: open, closed_at: null })[0]?.id ??
      fail("열린 배포가 없습니다: " + open, "DEPLOY_NOT_FOUND")
    );
  }
  all(rows = new WorkTasks(this.repo).allTasks()) {
    const items = this.items(),
      tasks = new Map(rows.map((t) => [t.work_id + " " + t.number, t])),
      storyOf = storiesOf(rows),
      closed = this.repo
        .rows("deploys")
        .filter((d) => d.closed_at !== null)
        .sort((a, b) => b.closed_at - a.closed_at);
    return [...this.open(), ...closed].map((deploy): Data => ({
      ...deploy,
      service_states: this.serviceStates(
        deploy.id,
        items.filter((i) => i.deploy_id === deploy.id),
      ),
      orders: Object.fromEntries(
        this.repo
          .rows("deploy_orders", { deploy_id: deploy.id })
          .map((o) => [o.work_id, o.why]),
      ),
      items: items
        .filter((i) => i.deploy_id === deploy.id)
        .map((i) => {
          if (!i.work_id)
            return {
              ...i,
              kind: "loose",
              title: i.note,
              key: looseDeployKey(i.number),
            };
          const task = tasks.get(i.work_id + " " + i.number),
            record = task?.record,
            story = storyOf({ work_id: i.work_id, story: task?.story });
          return {
            ...i,
            kind: task?.kind,
            title: task?.title,
            ...story,
            story_ticket:
              tasks.get(i.work_id + " " + story.story)?.record.ticket ?? "",
            ticket: record?.ticket ?? "",
            deploy_note: record?.deploy_note ?? "",
            prs: record?.prs ?? [],
            why: record?.why ?? "",
          };
        }),
    }));
  }
  list(work: string | null) {
    const items = this.items(),
      titles = new Map(
        work
          ? new WorkTasks(this.repo).list(work).map((t) => [t.number, t.title])
          : [],
      );
    return {
      deploys: this.open().map((deploy) => {
        const included = items.filter((i) => i.deploy_id === deploy.id);
        const why = work
          ? this.repo.rows("deploy_orders", {
              deploy_id: deploy.id,
              work_id: work,
            })[0]?.why
          : undefined;
        return {
          name: deploy.name,
          link: deployLinkOf(deploy.id),
          planned_on: deploy.planned_on,
          ...(why ? { why } : {}),
          services: this.serviceNames(included),
          service_states: this.serviceStates(deploy.id, included),
          items: included
            .filter((i) => work && i.work_id === work)
            .sort((a, b) => a.number - b.number)
            .map(({ number, state, services }) => ({
              number,
              title: titles.get(number),
              state,
              services,
            })),
          ...this.looseOf(included),
        };
      }),
      services: this.serviceNames(items),
    };
  }
  private looseOf(items: DeployItem[]) {
    const loose = items
      .filter((i) => !i.work_id)
      .sort((a, b) => a.number - b.number)
      .map(({ number, note, link, state, services }) => ({
        key: looseDeployKey(number),
        note,
        link,
        state,
        services,
      }));
    return loose.length ? { loose } : {};
  }
  add(
    work: string | null,
    number: unknown,
    input: {
      name: unknown;
      services: unknown;
      planned_on?: unknown;
      note?: unknown;
      link?: unknown;
      why?: unknown;
    },
  ) {
    const name = deployName(input.name),
      services = deployServices(input.services),
      known =
        work && number !== null && number !== undefined
          ? this.mergedOf(work, Number(number))
          : new Map<string, string>();
    for (const service of services)
      service.merge_commit ??= known.get(service.service) ?? null;
    const unmerged = services
      .filter((s) => !s.merge_commit)
      .map((s) => s.service);
    if (unmerged.length)
      fail(
        `머지 커밋이 없는 서비스는 배포에 묶을 수 없습니다: ${unmerged.join(", ")}. 머지한 뒤 ${unmerged[0]}@커밋으로 적어 묶고, 머지 전이거나 revert했으면 묶지 마세요(이미 묶였으면 배포에서 빼세요)`,
        "DEPLOY_NO_COMMIT",
      );
    const planned_on =
      input.planned_on === undefined ? undefined : deployDate(input.planned_on);
    if (number === null || number === undefined)
      return this.addLoose(name, services, planned_on, input);
    if (!work) fail("카드를 묶으려면 업무가 있는 대화에서 하세요");
    return this.repo.transaction(() => {
      const task = new WorkTasks(this.repo).read(work, number);
      if (task.kind === "story")
        fail(
          `스토리 #${task.number}은 배포에 직접 넣지 않습니다. 이번 배포에 나가는 카드를 하나씩 넣으세요. 카드를 넣으면 스토리도 그 배포에 함께 보입니다`,
          "STORY_ITEM",
        );
      if (["qa", "review"].includes(task.record.type))
        fail(
          `카드 #${task.number}은 QA·리뷰 카드라 배포에 묶지 않습니다. 변경을 실제로 한 카드를 찾거나 새로 만들어 그 카드를 묶으세요`,
          "DEPLOY_CHECK_CARD",
        );
      if (
        !task.record.prs.some(
          (url) => prLinkState(task.record, url) === "merged",
        )
      )
        fail(
          `카드 #${task.number}에 머지한 PR이 연결되지 않아 배포에 묶을 수 없습니다. 배포에는 그 변경을 실제로 한 카드를 묶습니다. 이 카드가 그 카드면 머지한 PR을 적고 머지됨으로 표시한 뒤 다시 묶고, 확인·답변만 하는 카드면 변경을 한 카드를 찾거나 새로 만들어 묶으세요. PR 주소를 모르면 지어내지 말고 사용자에게 물으세요`,
          "DEPLOY_NO_PR",
        );
      const { deploy_id, created } = this.openDeploy(name, planned_on);
      const key = { deploy_id, work_id: work, number: task.number },
        saved = this.items(key)[0],
        row = {
          services_json: JSON.stringify(services),
          updated: Date.now() / 1000,
        };
      if (saved) {
        this.repo.update("deploy_items", key, row);
        forgetUnusedDeployParts(this.repo, deploy_id);
      } else
        this.repo.insert("deploy_items", { ...key, ...row, state: "pending" });
      this.refuseOrderLoop(deploy_id);
      if (input.why !== undefined) this.saveWhy(deploy_id, work, input.why);
      return {
        deploy: name,
        created,
        number: task.number,
        state: this.items(key)[0].state,
        services,
        open: this.open().map((d) => d.name),
        used: this.serviceNames(),
      };
    });
  }
  addLooseTo(deploy: string, input: Data) {
    const { name } =
      this.repo.rows("deploys", { id: deploy })[0] ??
      fail("배포를 찾을 수 없습니다");
    return this.add(null, null, {
      name,
      services: (Array.isArray(input.services) ? input.services : []).map(
        (value: unknown) => serviceSpec(String(value)),
      ),
      note: input.note,
      link: input.link,
    });
  }
  rename(deploy: string, next: unknown, before?: unknown) {
    const { id, name } = this.read(deploy),
      renamed = deployName(next);
    if (before !== undefined) expectVersion(name, before, "배포");
    if (
      renamed !== name &&
      this.repo.rows("deploys", { name: renamed, closed_at: null }).length
    )
      fail(
        `열린 배포 "${renamed}"이 이미 있습니다. 다른 이름을 쓰거나, 합치려면 항목을 그 배포에 다시 묶으세요`,
        "DEPLOY_EXISTS",
      );
    this.repo.update("deploys", { id }, { name: renamed });
    return { deploy: renamed, before: name };
  }
  why(deploy: string, work: string, text: unknown, before?: unknown) {
    if (!this.repo.rows("works", { id: work }).length)
      fail("업무를 찾을 수 없습니다");
    const { id, name } = this.read(deploy);
    if (before !== undefined)
      expectVersion(
        this.repo.rows("deploy_orders", { deploy_id: id, work_id: work })[0]
          ?.why ?? "",
        before,
        "배포",
      );
    return { deploy: name, why: this.saveWhy(id, work, text) };
  }
  private saveWhy(deploy_id: string, work_id: string, text: unknown) {
    const why = typeof text === "string" ? text.trim() : "";
    if (why.length > deployOrderReasonMaxLength || !isPlainText(why))
      fail(`순서 사유는 ${deployOrderReasonMaxLength}자 이내로 적으세요`);
    const key = { deploy_id, work_id };
    this.repo.delete("deploy_orders", key);
    if (why) this.repo.insert("deploy_orders", { ...key, why });
    return why;
  }
  private refuseOrderLoop(deploy_id: string) {
    const items = this.items({ deploy_id }),
      loop = deployOrderLoop(items);
    if (!loop) return;
    const titleOf = (work_id: string) =>
        `"${this.repo.rows("works", { id: work_id })[0]?.title}"`,
      places = loop.slice(1).map((to, i) => {
        const from = loop[i];
        return {
          arrow: `${from} → ${to}`,
          items: items.filter((item) =>
            edgesOf([item], items).some((e) => e.from === from && e.to === to),
          ),
        };
      }),
      works = [
        ...new Set(
          places.flatMap((place) => place.items.map((item) => item.work_id)),
        ),
      ].filter(Boolean),
      reasons = works.map(
        (work_id) =>
          `${titleOf(work_id)} ${
            this.repo.rows("deploy_orders", { deploy_id, work_id })[0]?.why ??
            "사유 없음"
          }`,
      );
    fail(
      `배포 순서가 제자리로 돌아옵니다: ${loop.join(" → ")}. 화살표를 적은 곳: ${places
        .map(
          (place) =>
            `${place.arrow} ${place.items
              .map((item) =>
                item.work_id
                  ? `${titleOf(item.work_id)} #${item.number}`
                  : looseDeployKey(item.number),
              )
              .join(", ")}`,
        )
        .join(
          "; ",
        )}. 업무별 사유: ${reasons.join("; ") || "없음"}. 아무것도 바꾸지 않았습니다. 화살표마다 어기면 깨지는 것을 견줘, 어느 화살표를 뺄지 논의해 정하세요`,
      "DEPLOY_ORDER_LOOP",
    );
  }
  private openDeploy(name: string, planned_on: string | undefined) {
    const existing = this.repo.rows("deploys", { name, closed_at: null })[0],
      deploy_id = existing?.id ?? randomUUID();
    if (!existing && this.repo.rows("deploys", { name }).length)
      fail(
        `닫힌 배포입니다: ${name}. 여기에 넣으려면 ${cliName} deploy reopen "${name}"으로 다시 열고, 새 배포면 다른 이름을 쓰세요`,
        "DEPLOY_CLOSED",
      );
    if (!existing)
      this.repo.insert("deploys", {
        id: deploy_id,
        name,
        planned_on: planned_on ?? null,
      });
    else if (planned_on !== undefined)
      this.repo.update("deploys", { id: deploy_id }, { planned_on });
    return { deploy_id, created: !existing };
  }
  private addLoose(
    name: string,
    services: DeployItem["services"],
    planned_on: string | undefined,
    input: { note?: unknown; link?: unknown },
  ) {
    const note =
      typeof input.note === "string" && input.note.trim()
        ? taskText(input.note, "설명")
        : fail("카드 없이 넣을 때는 --note로 한 줄 설명을 적으세요");
    if (note.length > deployNoteMaxLength || note.includes("\n"))
      fail(`설명은 한 줄, ${deployNoteMaxLength}자 이내로 적으세요`);
    const link = deployLink(input.link);
    return this.repo.transaction(() => {
      const { deploy_id, created } = this.openDeploy(name, planned_on);
      const number =
        Math.max(
          0,
          ...this.items({ deploy_id, work_id: "" }).map((i) => i.number),
        ) + 1;
      this.repo.insert("deploy_items", {
        deploy_id,
        work_id: "",
        number,
        services_json: JSON.stringify(services),
        state: "pending",
        updated: Date.now() / 1000,
        note,
        link,
      });
      this.refuseOrderLoop(deploy_id);
      return {
        deploy: name,
        created,
        key: looseDeployKey(number),
        state: "pending",
        services,
        note,
        link,
        open: this.open().map((d) => d.name),
        used: this.serviceNames(),
      };
    });
  }
  mark(
    deploy: string,
    items: { work_id: string; number: number }[],
    state: unknown,
  ) {
    const next = deployState(state);
    if (next === "delayed")
      fail(
        `이번에 안 나가는 항목(머지 안 됨 등)은 배포에 남기지 말고 ${cliName} deploy remove "배포 이름" N --why "이유"로 빼세요. 서비스 하나만 밀리면 서비스 이름에 delayed를 쓰세요`,
        "DEPLOY_USE_REMOVE",
      );
    return this.repo.transaction(() => {
      const { id, name } = this.read(deploy),
        updated = Date.now() / 1000;
      for (const { work_id, number } of items) {
        const key = { deploy_id: id, work_id, number },
          found =
            this.items(key)[0] ??
            fail(
              `${name}에 ${work_id ? "#" + number : looseDeployKey(number)} 항목이 없습니다`,
              "DEPLOY_ITEM_NOT_FOUND",
            );
        const shared = servicesOf(
          this.items({ deploy_id: id }).filter(
            (other) => other.work_id !== work_id || other.number !== number,
          ),
        );
        for (const { service } of found.services)
          if (
            ["deployed", "pending"].includes(next) ||
            !shared.includes(service)
          )
            this.setService(id, service, next);
        this.repo.update("deploy_items", key, { state: next, updated });
      }
      return { deploy: name, state: next, items: items.length };
    });
  }
  private setService(deploy_id: string, service: string, state: DeployState) {
    const key = { deploy_id, service };
    this.repo.delete("deploy_services", key);
    if (state !== "pending")
      this.repo.insert("deploy_services", {
        ...key,
        state,
        updated: Date.now() / 1000,
      });
  }
  markServices(deploy: string, services: unknown, state: unknown) {
    const next = deployState(state);
    return this.repo.transaction(() => {
      const { id, name } = this.read(deploy),
        known = this.serviceNames(this.items({ deploy_id: id }));
      if (!Array.isArray(services) || !services.length)
        fail("표시할 서비스를 적으세요");
      const names = services.map(serviceName);
      for (const [i, service] of names.entries()) {
        if (!known.includes(service))
          fail(
            `${name}에 ${services[i]} 서비스가 없습니다. 이 배포의 서비스: ${known.join(", ")}`,
            "DEPLOY_SERVICE_NOT_FOUND",
          );
        this.setService(id, service, next);
      }
      return {
        deploy: name,
        state: next,
        services: names,
        items: this.items({ deploy_id: id }).map(
          ({ work_id, number, state, deployed, services }) => ({
            ...(work_id
              ? { work_id, number }
              : { key: looseDeployKey(number) }),
            state,
            deployed,
            of: services.length,
          }),
        ),
      };
    });
  }
  markAll(deploy: string, state: unknown) {
    const { id } = this.read(deploy);
    return this.mark(
      deploy,
      this.items({ deploy_id: id }).map(({ work_id, number }) => ({
        work_id,
        number,
      })),
      state,
    );
  }
  close(deploy: string, input: { confirmed?: unknown; note?: unknown } = {}) {
    const asked = answer(input.confirmed),
      written =
        input.note === undefined ? undefined : taskText(input.note, "메모");
    return this.repo.transaction(() => {
      const { id, name, note: kept } = this.read(deploy),
        pending = this.items({ deploy_id: id }).filter(deployWaiting).length,
        note = asked
          ? [written ?? kept, "사람 확인: " + asked].filter(Boolean).join(" · ")
          : written;
      if (pending && input.confirmed !== true && !asked)
        fail(
          `서비스가 다 나가지 않은 항목 ${pending}개가 있습니다. 나간 서비스는 ${cliName} deploy mark "${name}" 서비스 deployed로 표시하고, 이번에 안 나가는 항목이 있으면 사람에게 확인받은 답을 --confirmed에 적어 닫으세요`,
          "DEPLOY_PENDING",
        );
      const closed_at = Date.now() / 1000;
      this.repo.update(
        "deploys",
        { id },
        note === undefined ? { closed_at } : { closed_at, note },
      );
      return { deploy: name, closed_at, pending };
    });
  }
  reopen(name: unknown) {
    const open = deployName(name);
    if (this.repo.rows("deploys", { name: open, closed_at: null }).length)
      fail("이미 열린 배포입니다: " + open, "DEPLOY_OPEN");
    const { id } =
      this.repo
        .rows("deploys", { name: open })
        .sort((a, b) => b.closed_at - a.closed_at)[0] ??
      fail("배포를 찾을 수 없습니다", "DEPLOY_NOT_FOUND");
    this.repo.update("deploys", { id }, { closed_at: null });
    return { deploy: open, reopened: true };
  }
  private mergedOf(work: string, number: number) {
    const merged = new Map<string, string>();
    for (const t of new WorkTasks(this.repo).list(work))
      if (t.number === number || t.story === number)
        for (const entry of t.record.merged ?? [])
          merged.set(entry.service, entry.commit);
    return merged;
  }
  private mergeLocations(deploys: Data[], items: DeployItem[]) {
    const closed = new Set(
        deploys.filter((d) => d.closed_at !== null).map((d) => d.id),
      ),
      released = new Set(
        this.repo
          .rows("deploy_services", { state: "deployed" })
          .map((row) => row.deploy_id + " " + row.service),
      ),
      locations = items.flatMap((item) =>
        item.services.flatMap(({ service, merge_commit }) => {
          const deployed =
            item.state === "deployed" ||
            released.has(item.deploy_id + " " + service);
          return !deployed && closed.has(item.deploy_id)
            ? []
            : [{ item, service, merge_commit, deployed }];
        }),
      );
    return (task: WorkTask, merge: WorkTask["record"]["merged"][number]) => {
      const matches = locations.filter(
        ({ item, service, merge_commit }) =>
          service === merge.service &&
          (merge_commit === merge.commit ||
            (item.work_id === task.work_id && item.number === task.story)),
      );
      const own = matches.filter(
        ({ item }) =>
          item.work_id === task.work_id && item.number === task.number,
      );
      const linked = own.length ? own : matches;
      const found = linked.find((m) => !m.deployed) ?? linked.at(-1);
      return (
        found && { deploy_id: found.item.deploy_id, deployed: found.deployed }
      );
    };
  }
  candidates(rows = new WorkTasks(this.repo).allTasks()) {
    const locate = this.mergeLocations(this.repo.rows("deploys"), this.items()),
      out = [];
    for (const work of this.repo.rows("works"))
      for (const t of rows
        .filter((t) => t.work_id === work.id)
        .sort(boardOrder)) {
        if (t.status === "cancelled" || taskReviewsPr(t.record)) continue;
        const waiting = t.record.merged.filter((merge) => !locate(t, merge));
        if (waiting.length)
          out.push({
            work_id: work.id,
            work: work.title,
            number: t.number,
            kind: t.kind,
            title: t.title,
            services: waiting,
          });
      }
    return out;
  }
  private prState(
    t: WorkTask,
    deploys: Data[],
    items: DeployItem[],
    locate: ReturnType<WorkDeploys["mergeLocations"]>,
    shipped: Set<string>,
  ): {
    state: PrState;
    deploy?: string;
    deploy_id?: string;
    settled?: boolean;
    review?: boolean;
  } | null {
    const links = t.record.prs
      .map((url) => prLinkState(t.record, url))
      .sort((a, b) => prStateOrder.indexOf(a) - prStateOrder.indexOf(b));
    if (taskReviewsPr(t.record))
      return t.status === "done" ? null : { state: links[0], review: true };
    const asked = links.find((state) => prLinkStage[state] === "pending");
    const own = t.record.merged,
      of = (item: { deploy_id: string }) =>
        deploys.find((d) => d.id === item.deploy_id),
      merged = {
        state: "merged" as const,
        settled: ![
          ...own.map((m) => m.service),
          ...t.record.prs.map((url) => pullOf(url)?.repo),
        ].some((service) => service && shipped.has(service)),
      };
    const inside = own.length
      ? own.map((merge) => locate(t, merge))
      : items
          .filter(
            (i) =>
              i.work_id === t.work_id &&
              (i.number === t.number ||
                (t.status === "done" && i.number === t.story)),
          )
          .map((i) => ({
            deploy_id: i.deploy_id,
            deployed: i.state === "deployed",
          }));
    if (inside.some((match) => !match)) return merged;
    const open = inside.find((i) => i && !i.deployed && !of(i)?.closed_at),
      last = inside.filter((i) => i?.deployed).at(-1);
    if (open) return { state: "waiting", deploy_id: open.deploy_id };
    if (last)
      return {
        state: "out",
        deploy: of(last)?.name,
        deploy_id: last.deploy_id,
      };
    if (own.length || links.some((state) => prLinkStage[state] === "merged"))
      return merged;
    return t.status === "done" || !asked ? null : { state: asked };
  }
  prStates(rows = new WorkTasks(this.repo).allTasks()) {
    const deploys = this.repo.rows("deploys"),
      items = this.items(),
      locate = this.mergeLocations(deploys, items),
      shipped = new Set(servicesOf(items));
    return this.repo.rows("works").flatMap((work) => {
      const tasks = rows
          .filter((t) => t.work_id === work.id && t.status !== "cancelled")
          .sort((a, b) => a.number - b.number),
        cards = tasks.flatMap((t) => {
          const state = t.record.prs.length
            ? this.prState(t, deploys, items, locate, shipped)
            : null;
          return state
            ? [
                {
                  work_id: work.id,
                  number: t.number,
                  kind: t.kind,
                  title: t.title,
                  story: t.story,
                  prs: t.record.prs,
                  pr_states: t.record.pr_states,
                  updated: t.updated,
                  ...state,
                },
              ]
            : [];
        });
      return tasks.flatMap((t) => {
        const own = cards.filter((c) => c.number === t.number),
          under =
            t.kind === "story" ? cards.filter((c) => c.story === t.number) : [];
        if (!under.length) return own;
        const first = [...own, ...under].sort(
          (a, b) =>
            prStateOrder.indexOf(a.state) - prStateOrder.indexOf(b.state),
        )[0];
        return [
          {
            work_id: work.id,
            number: t.number,
            kind: t.kind,
            title: t.title,
            story: null,
            prs: t.record.prs,
            pr_states: t.record.pr_states,
            updated: t.updated,
            state: first.state,
            deploy: first.deploy,
            deploy_id: first.deploy_id,
            settled: [...own, ...under].every(
              (c) => c.state === "out" || c.settled,
            ),
            review: [...own, ...under].every((c) => c.review),
          },
        ];
      });
    });
  }
  progress(states = this.prStates()) {
    const away = awayWorks(this.repo),
      rows = states.filter(
        (t) => !away.has(t.work_id) && t.state !== "out" && !t.settled,
      ),
      by = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
        prStateOrder.indexOf(a.state) - prStateOrder.indexOf(b.state) ||
        a.work_id.localeCompare(b.work_id) ||
        a.number - b.number,
      line = ({
        work_id,
        number,
        kind,
        title,
        prs,
        state,
        review,
      }: (typeof rows)[number]) => ({
        work_id,
        number,
        kind,
        title,
        prs,
        state,
        review: !!review,
      }),
      under = (story: (typeof rows)[number]) =>
        rows.filter(
          (t) => t.work_id === story.work_id && t.story === story.number,
        ),
      stories = rows.filter((t) => t.kind === "story");
    return [
      ...rows
        .filter(
          (t) =>
            t.kind !== "story" &&
            !stories.some(
              (s) => s.work_id === t.work_id && s.number === t.story,
            ),
        )
        .sort(by)
        .map(line),
      ...stories
        .sort(by)
        .map((s) => ({ ...line(s), cards: under(s).sort(by).map(line) })),
    ];
  }
  date(deploy: string, value: unknown, before?: unknown) {
    const { id, name, planned_on: was } = this.read(deploy),
      planned_on = value === "none" || value === "" ? null : deployDate(value);
    if (before !== undefined) expectVersion(was, before, "배포");
    this.repo.update("deploys", { id }, { planned_on });
    return { deploy: name, planned_on };
  }
  leave(deploy: string, work_id: string, number: number, why?: unknown) {
    const reason = why === undefined ? "" : taskText(why, "뺀 이유");
    return this.repo.transaction(() => {
      const { id, name } = this.read(deploy),
        key = { deploy_id: id, work_id, number },
        all = this.items({ deploy_id: id }),
        found =
          all.find((i) => i.work_id === work_id && i.number === number) ??
          fail(
            `${name}에 ${work_id ? "#" + number : looseDeployKey(number)} 항목이 없습니다`,
            "DEPLOY_ITEM_NOT_FOUND",
          ),
        rest = all.filter((i) => i !== found),
        outside = afterOutside(rest),
        waited = found.services
          .map((s) => s.service)
          .filter((service) => outside.includes(service));
      this.repo.delete("deploy_items", key);
      forgetUnusedDeployParts(this.repo, id);
      if (work_id) {
        const day = new Date().toLocaleString("sv-SE").slice(5, 10);
        new WorkTasks(this.repo).note(work_id, number, {
          append: [`${day} · ${name}에서 뺌${reason ? " · " + reason : ""}`],
        });
      }
      return {
        deploy: name,
        removed: work_id ? number : looseDeployKey(number),
        left: rest.length,
        ...(waited.length ? { waited } : {}),
      };
    });
  }
  remove(deploy: string, confirmed: unknown) {
    const asked = answer(confirmed);
    if (confirmed !== true && !asked)
      fail(
        "배포를 지우는 것은 사람에게 확인받은 답이 있어야 합니다. 대화에서 물어 받은 답을 --confirmed에 적으세요",
        "DEPLOY_CONFIRM",
      );
    return this.repo.transaction(() => {
      const found =
          this.repo.rows("deploys", { id: deploy })[0] ??
          this.repo
            .rows("deploys", { name: deployName(deploy) })
            .sort(
              (a, b) =>
                Number(a.closed_at !== null) - Number(b.closed_at !== null) ||
                (b.closed_at ?? 0) - (a.closed_at ?? 0),
            )[0] ??
          fail("배포를 찾을 수 없습니다: " + deploy, "DEPLOY_NOT_FOUND"),
        items = this.repo.rows("deploy_items", { deploy_id: found.id }).length;
      for (const table of [
        "deploy_items",
        "deploy_services",
        "deploy_orders",
      ] as const)
        this.repo.delete(table, { deploy_id: found.id });
      this.repo.delete("deploys", { id: found.id });
      return {
        deploy: found.name,
        removed: items,
        ...(asked ? { confirmed: asked } : {}),
      };
    });
  }
  tag(work: string, show: boolean) {
    if (!this.repo.rows("works", { id: work }).length)
      fail("업무를 찾을 수 없습니다");
    this.repo.update("works", { id: work }, { show_deploy_tag: Number(show) });
    return { show_deploy_tag: show };
  }
}
