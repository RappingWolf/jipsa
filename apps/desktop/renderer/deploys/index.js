import {
  $,
  button,
  dateBox,
  element,
  error,
  escapeTakesBackTyping,
  exposeToScripts,
  listing,
  rpc,
  typed,
} from "../common.js";
import { t, uiLanguage } from "../i18n.js";
import {
  conversationPicker,
  sendLabel,
  sendToConversation,
} from "../macros/index.js";
import {
  deployItemsState,
  deployNameMaxLength,
  deployOrderReasonMaxLength,
  deployStateNames,
  deployWaiting,
  deployLinkOf,
  edgesOf,
  servicesOf,
} from "../packages/deploys/shared.js";
import { cardsFold, pressable, storyTag } from "../tasks/story-cards.js";
import { openWorkTask } from "../tasks/decisions.js";
import { drawTaskColumns, locateTask, openWorkBoard } from "../tasks/index.js";
import { draw } from "../workspace.js";
import { shortTime } from "../time.js";
export let deployList = [];
const folded = new Set(
    JSON.parse(localStorage.getItem("jipsa.deployFolds") || "[]"),
  ),
  keepFolds = () =>
    localStorage.setItem("jipsa.deployFolds", JSON.stringify([...folded])),
  workColors = ["#4a6fa5", "#7a5ea8", "#3d8a96", "#b0567a", "#8a6f3d"],
  boxWidth = 268,
  boxGap = 92,
  boxRowGap = 12,
  boxAnchor = 24,
  chipWidth = 210;
let viewing = null,
  confirming = false,
  deleting = false,
  viewMode = localStorage.getItem("jipsa.deployView") || "list";
export function deployStateName(state) {
  return deployStateNames[state][uiLanguage === "en" ? 1 : 0];
}
function stateText(items) {
  const left = items.filter(deployWaiting).length;
  return left && left < items.length
    ? deployStateName("pending") + " " + left
    : deployStateName(deployItemsState(items));
}
export function shownState(deploy) {
  const state = deployItemsState(deploy.items);
  return !deploy.closed_at
    ? [stateText(deploy.items), state]
    : deploy.items.length && !deploy.items.some(deployWaiting)
      ? [deployStateName(state), state]
      : [t("닫힘"), "closed"];
}
function itemText(item) {
  return item.state === "partial"
    ? deployStateName("partial") +
        " " +
        item.deployed +
        "/" +
        item.services.length
    : deployStateName(item.state);
}
function itemLabel(item) {
  if (item.kind === "loose") return t("카드 없음") + " " + item.key;
  return t(item.kind === "story" ? "스토리" : "카드") + " #" + item.number;
}
function itemMark(item, tag) {
  const mark = element(tag);
  if (item.kind === "story") mark.append(storyTag(), " #" + item.number);
  else mark.textContent = itemLabel(item);
  return mark;
}
function workOf(id) {
  return (listing.works || []).find((work) => work.id === id);
}
function workName(id) {
  return id ? (workOf(id)?.title ?? "") : t("카드 없음");
}
function workLink(id) {
  if (!id) return workName(id);
  const link = button(
    workName(id),
    () => {
      $("deploy-dialog").close();
      openWorkBoard(id);
    },
    "deploy-link",
  );
  link.title = t("업무 보드 열기");
  return link;
}
function cardLink(item, ...parts) {
  if (item.kind === "loose") {
    const text = element("span");
    text.append(...parts.flatMap((part, i) => (i ? [" ", part] : [part])));
    return text;
  }
  const link = button(
    "",
    () => openWorkTask(item.work_id, item.number).catch(error),
    "deploy-link",
  );
  link.append(...parts);
  link.title = t("카드 열기");
  return link;
}
function firstStep(item) {
  return Math.min(...item.services.map((service) => service.step ?? Infinity));
}
function byWork(items) {
  const groups = new Map();
  for (const item of [...items].sort(
    (a, b) => firstStep(a) - firstStep(b) || a.number - b.number,
  ))
    groups.set(item.work_id, [...(groups.get(item.work_id) || []), item]);
  return groups;
}
function storyHead(deploy, cards) {
  const [card] = cards,
    services = [
      ...new Map(
        cards.flatMap((c) => c.services).map((s) => [s.service, s]),
      ).values(),
    ];
  return (
    cards.find((c) => c.kind === "story") ?? {
      work_id: card.work_id,
      number: card.story,
      kind: "story",
      derived: true,
      title: card.story_title,
      ticket: card.story_ticket,
      story: null,
      services,
      state: deployItemsState(cards),
      deployed: services.filter(
        (s) => serviceState(deploy, s.service) === "deployed",
      ).length,
    }
  );
}
function storyFirst(deploy, items) {
  const under = (number) =>
      items.filter((i) => i.kind !== "story" && i.story === number),
    stories = [
      ...new Set(
        items.map((i) => (i.kind === "story" ? i.number : i.story) ?? null),
      ),
    ].filter((number) => number !== null);
  return [
    ...stories.flatMap((number) => [
      {
        item: storyHead(deploy, [
          ...items.filter((i) => i.kind === "story" && i.number === number),
          ...under(number),
        ]),
        child: false,
      },
      ...under(number).map((item) => ({ item, child: true })),
    ]),
    ...items
      .filter((i) => i.kind !== "story" && (i.story ?? null) === null)
      .map((item) => ({ item, child: false })),
  ];
}
function serviceState(deploy, service) {
  return deploy.service_states?.[service] ?? "pending";
}
function flows(deploy) {
  const names = servicesOf(deploy.items),
    works = [...byWork(deploy.items)],
    edges = [];
  for (const [work, items] of works)
    for (const edge of edgesOf(items, deploy.items))
      edges.push({ ...edge, work });
  const root = new Map(names.map((name) => [name, name])),
    find = (name) => (root.get(name) === name ? name : find(root.get(name)));
  for (const edge of edges) root.set(find(edge.from), find(edge.to));
  const linked = new Set(edges.flatMap((edge) => [edge.from, edge.to])),
    groups = new Map(),
    depth = new Map(names.map((name) => [name, 0]));
  for (const name of names)
    if (linked.has(name))
      groups.set(find(name), [...(groups.get(find(name)) || []), name]);
  for (let i = 0; i < names.length; i++)
    for (const { from, to } of edges)
      if (depth.get(to) < depth.get(from) + 1 && depth.get(from) < names.length)
        depth.set(to, depth.get(from) + 1);
  return {
    edges,
    depth,
    free: names.filter((name) => !linked.has(name)),
    groups: [...groups.values()],
    colors: new Map(
      works.map(([work], i) => [
        work,
        work ? workColors[i % workColors.length] : "#8a9099",
      ]),
    ),
  };
}
function dot(color) {
  const mark = element("i", undefined, "deploy-dot");
  mark.style.background = color;
  return mark;
}
function foldable(key, title, ...extra) {
  const box = element("details", undefined, "deploy-fold"),
    summary = element("summary");
  box.open = !folded.has(key);
  box.ontoggle = () => {
    if (box.open) folded.delete(key);
    else folded.add(key);
    keepFolds();
  };
  summary.append(...[title, ...extra].filter(Boolean));
  box.append(summary);
  return box;
}
function tinted(box, color) {
  box.classList.add("deploy-tinted");
  box.style.setProperty("--work", color);
  return box;
}
function storyFold(row, children, key) {
  const line = element("div", undefined, "deploy-story"),
    tray = element("div", undefined, "glance-tray deploy-story-cards"),
    show = () => {
      const shut = folded.has(key),
        fold = cardsFold(children.length, !shut, () => {
          if (shut) folded.delete(key);
          else folded.add(key);
          keepFolds();
          show();
        });
      fold.classList.add("deploy-story-fold");
      fold.title = t(shut ? "스토리 펼치기" : "스토리 접기");
      line.querySelector(".deploy-story-fold")?.remove();
      line.prepend(fold);
      tray.hidden = shut;
      for (const child of children) child.hidden = shut;
    };
  row.replaceWith(line);
  line.append(row);
  line.after(tray);
  tray.append(...children);
  show();
}
async function markServices(deploy, services, state) {
  try {
    await rpc("deploy_mark", { deploy: deploy.id, services, state });
    await refreshDeploys();
    drawDeploys();
    if ($("deploy-dialog").open) drawDeployView();
  } catch (e) {
    error(e);
  }
}
function carried(deploy, service) {
  return deploy.items.flatMap((item) =>
    item.services
      .filter((entry) => entry.service === service)
      .map((entry) => ({ item, commit: entry.merge_commit })),
  );
}
const sharedOpen = new Set();
function sharedItems(deploy, service, scope) {
  const list = element("div", undefined, "deploy-shared-items");
  for (const { item } of carried(deploy, service)) {
    const row = button("", () =>
      (item.kind === "loose"
        ? item.link && window.jipsa.open(item.link)
        : openWorkTask(item.work_id, item.number)
      )?.catch?.(error),
    );
    if (item.work_id && item.work_id !== scope)
      row.append(
        element(
          "small",
          (workOf(item.work_id)?.title ?? "") + " · ",
          "deploy-shared-work",
        ),
      );
    row.append(itemMark(item, "small"), element("span", item.title));
    row.title = itemLabel(item) + " " + item.title;
    list.append(row);
  }
  return list;
}
function serviceLine(deploy, item) {
  const line = element("span", undefined, "deploy-services"),
    lines = linesOf([item]),
    stepped = new Set(lines.flat(2)),
    name = (service) =>
      element(
        "span",
        service,
        "deploy-service " + serviceState(deploy, service),
      );
  lines.forEach((levels, k) => {
    if (k) line.append(" / ");
    levels.forEach((names, i) => {
      if (i) line.append(element("i", "→"));
      names.forEach((service, j) =>
        line.append(...(j ? [", "] : []), name(service)),
      );
    });
  });
  servicesOf([item])
    .filter((service) => !stepped.has(service))
    .forEach((service, i) =>
      line.append(...(i || lines.length ? [" · "] : []), name(service)),
    );
  line.title = line.textContent;
  return line;
}
export function deployServices(work, number) {
  for (const deploy of deployList) {
    const item = deploy.items.find(
      (item) => item.work_id === work && item.number === number,
    );
    if (item) return serviceLine(deploy, item);
  }
  return null;
}
function serviceChip(deploy, service, free, scope) {
  const state = serviceState(deploy, service),
    chip = element("span", undefined, "deploy-svc-chip " + state),
    count = carried(deploy, service).length;
  if (free) chip.append(element("small", t("언제든"), "deploy-any"));
  chip.append(element("span", service));
  if (count) {
    const key = [deploy.id, service, scope ?? ""].join(" "),
      shared = button(
        "",
        () => {
          if (sharedOpen.has(key)) sharedOpen.delete(key);
          else sharedOpen.add(key);
          show();
        },
        "deploy-shared",
      ),
      show = () => {
        const open = sharedOpen.has(key);
        chip.querySelector(".deploy-shared-items")?.remove();
        chip.classList.toggle("open", open);
        shared.textContent = t("항목") + " " + count;
        shared.setAttribute("aria-expanded", String(open));
        shared.title = t("이 서비스로 나가는 항목 보기");
        if (open) chip.append(sharedItems(deploy, service, scope));
      };
    chip.append(shared);
    show();
  }
  if (state !== "pending")
    chip.append(element("small", deployStateName(state), "deploy-svc-state"));
  return chip;
}
function nodeHeight(deploy, service) {
  return 44 + 22 * carried(deploy, service).length;
}
function serviceBox(deploy, service, colors, editable, free) {
  const state = serviceState(deploy, service),
    items = carried(deploy, service),
    box = element("div", undefined, "deploy-node " + state),
    head = element("div", undefined, "deploy-node-head"),
    name = element("label", undefined, "deploy-node-name"),
    check = element("input");
  box.dataset.service = service;
  check.type = "checkbox";
  check.checked = state === "deployed";
  check.disabled = !editable;
  check.setAttribute("aria-label", service + " " + deployStateName("deployed"));
  check.onchange = () =>
    markServices(deploy, [service], check.checked ? "deployed" : "pending");
  name.append(check);
  if (free) name.append(element("small", t("언제든"), "deploy-any"));
  name.append(element("strong", service));
  head.append(name);
  if (items.length > 1)
    head.append(
      element("small", t("항목") + " " + items.length, "deploy-shared"),
    );
  if (state === "deployed")
    head.append(element("small", deployStateName(state), "deploy-node-state"));
  else if (state !== "pending") {
    const clear = button(
      deployStateName(state) + " ✕",
      () => markServices(deploy, [service], "pending"),
      "deploy-node-clear",
    );
    clear.title = t("배포 전으로");
    clear.disabled = !editable;
    head.append(clear);
  } else if (editable) {
    const menu = element("details", undefined, "deploy-node-menu"),
      list = element("div");
    menu.append(element("summary", "⋯"));
    menu.firstChild.setAttribute("aria-label", service + " " + t("상태"));
    for (const next of ["delayed", "rolled_back"])
      list.append(
        button(deployStateName(next), () =>
          markServices(deploy, [service], next),
        ),
      );
    menu.append(list);
    head.append(menu);
  }
  box.append(head);
  for (const { item, commit } of items) {
    const row = element("div", undefined, "deploy-node-item");
    row.append(
      dot(colors.get(item.work_id)),
      ...(item.work_id ? [workLink(item.work_id)] : []),
      cardLink(item, itemLabel(item)),
      commit
        ? element("code", commit, "deploy-commit")
        : element("small", t("커밋 없음"), "deploy-commit-empty"),
    );
    box.append(row);
  }
  return box;
}
function flowGraph(deploy, names, flow, editable, chipWork) {
  const columns = [],
    chips = chipWork !== undefined,
    nodeWidth = chips ? chipWidth : boxWidth,
    nodeGap = chips ? 52 : boxGap,
    rowGap = chips ? 6 : boxRowGap,
    anchor = chips ? 14 : boxAnchor,
    tall = (name) => (chips ? 28 : nodeHeight(deploy, name));
  for (const name of names) (columns[flow.depth.get(name)] ||= []).push(name);
  const cols = columns.filter(Boolean),
    rows = Math.max(...cols.map((col) => col.length)),
    heights = Array.from({ length: rows }, (_, r) =>
      Math.max(...cols.map((col) => (col[r] ? tall(col[r]) : 0))),
    ),
    tops = heights.map(
      (_, r) => heights.slice(0, r).reduce((a, b) => a + b, 0) + rowGap * r,
    ),
    place = new Map(),
    graph = element("div", undefined, "deploy-graph"),
    ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg"),
    width = cols.length * nodeWidth + (cols.length - 1) * nodeGap,
    height = tops.at(-1) + heights.at(-1);
  graph.style.width = width + "px";
  graph.style.height = height + "px";
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  graph.append(svg);
  cols.forEach((col, c) =>
    col.forEach((name, r) => {
      const box = chips
        ? serviceChip(deploy, name, false, chipWork)
        : serviceBox(deploy, name, flow.colors, editable, false);
      place.set(name, { x: c * (nodeWidth + nodeGap), y: tops[r], row: r });
      box.style.left = c * (nodeWidth + nodeGap) + "px";
      box.style.top = tops[r] + "px";
      box.style.width = nodeWidth + "px";
      box.style.height = tall(name) + "px";
      graph.append(box);
    }),
  );
  for (const edge of flow.edges.filter((edge) => names.includes(edge.from))) {
    const from = place.get(edge.from),
      to = place.get(edge.to),
      lean = Math.max(-1, Math.min(1, to.row - from.row)) * 10,
      x1 = from.x + nodeWidth,
      y1 = from.y + anchor + lean,
      x2 = to.x - 9,
      y2 = to.y + anchor - lean * 1.2,
      bend = (x2 - x1) / 2,
      color = flow.colors.get(edge.work),
      path = document.createElementNS(ns, "path"),
      tip = document.createElementNS(ns, "path");
    path.setAttribute(
      "d",
      `M${x1} ${y1} C${x1 + bend} ${y1},${x2 - bend} ${y2},${x2} ${y2}`,
    );
    path.setAttribute("stroke", color);
    tip.setAttribute(
      "d",
      `M${x2} ${y2 - 4.5}L${x2 + 8} ${y2}L${x2} ${y2 + 4.5}z`,
    );
    tip.setAttribute("fill", color);
    path.dataset.from = tip.dataset.from = edge.from;
    path.dataset.to = tip.dataset.to = edge.to;
    svg.append(path, tip);
  }
  return graph;
}
function wholeOrder(deploy, flow, editable) {
  const title = element("strong", t("전체 배포 순서")),
    all = editable
      ? button(
          t("모두 배포됨"),
          async () => {
            try {
              await rpc("deploy_mark", {
                deploy: deploy.id,
                all: true,
                state: "deployed",
              });
              await refreshDeploys();
              drawDeployView();
            } catch (e) {
              error(e);
            }
          },
          "primary deploy-all",
        )
      : null,
    box = foldable(
      "whole " + deploy.id,
      title,
      element(
        "small",
        t("서비스는 한 번씩 · 체크하면 스토리·카드가 따라옵니다"),
      ),
      all,
    );
  box.classList.add("deploy-whole");
  all?.addEventListener("click", (event) => event.preventDefault());
  if (flow.free.length) {
    const row = element("div", undefined, "deploy-flow deploy-free");
    for (const name of flow.free) {
      const node = serviceBox(deploy, name, flow.colors, editable, true);
      node.style.width = boxWidth + 62 + "px";
      row.append(node);
    }
    box.append(row);
  }
  for (const names of flow.groups) {
    const row = element("div", undefined, "deploy-flow");
    row.append(flowGraph(deploy, names, flow, editable));
    box.append(row);
  }
  return box;
}
function orderWhy(deploy, work, items, editable) {
  const why = deploy.orders?.[work] || "",
    stepped = edgesOf(items, deploy.items).length > 0;
  if (!why && (!editable || !stepped)) return null;
  const row = element("p", undefined, "deploy-why"),
    text = element("span", why || t("사유 없음"), why ? "" : "muted");
  const actions = element("span");
  row.append(element("strong", t("배포 순서 선정 사유")), text, actions);
  if (!editable) return row;
  const edit = button(
    why ? t("수정") : t("직접 적기"),
    () => {
      const input = element("textarea");
      input.value = why;
      input.rows = Math.max(3, why.split("\n").length + 1);
      input.maxLength = deployOrderReasonMaxLength;
      input.setAttribute("aria-label", t("순서 사유"));
      let done = false;
      const save = async () => {
        if (done) return;
        done = true;
        try {
          if (input.value.trim() !== why) {
            await refuseIfChanged(
              deploy,
              (latest) => latest.orders?.[work] || "",
            );
            await rpc("deploy_why", {
              deploy: deploy.id,
              work_id: work,
              why: input.value,
            });
          }
          await refreshDeploys();
          drawDeployView();
        } catch (e) {
          error(e);
        }
      };
      input.onkeydown = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          done = true;
          drawDeployView();
        }
        if (
          event.key === "Enter" &&
          (event.metaKey || event.ctrlKey) &&
          !event.isComposing
        )
          save();
      };
      input.onblur = save;
      text.replaceWith(input);
      actions.replaceWith(
        element(
          "small",
          t("화살표마다 한 줄 · ⌘Enter(Windows는 Ctrl+Enter) 저장 · Esc 취소"),
          "muted",
        ),
      );
      edit.remove();
      input.focus();
    },
    "deploy-why-edit",
  );
  actions.append(edit);
  const ask = button(
    why ? t("AI에게 수정 요청") : t("AI에게 요청"),
    () => {
      const picker = conversationPicker(work),
        order = edgesOf(items, deploy.items)
          .map((edge) => edge.from + " → " + edge.to)
          .join(", "),
        send = button(
          sendLabel(picker),
          async () => {
            try {
              const request = (
                why
                  ? t(
                      '"{name}" 배포에서 이 업무의 배포 순서 선정 사유를 다시 봐 주세요. 지금 순서: {order}. 지금 사유: {why}. 카드와 코드에서 순서와 사유가 맞는지 확인하고, 고칠 것이 있으면 jipsa deploy why "{name}" "사유"로 화살표마다 한 줄씩 "앞 → 뒤: 어기면 깨지는 것"이 되게 고쳐 주세요. 순서 자체가 틀렸으면 고치기 전에 알려 주세요.',
                    )
                  : t(
                      '"{name}" 배포에서 이 업무의 배포 순서 선정 사유가 비어 있습니다. 지금 순서: {order}. 카드와 코드에서 왜 이 순서인지 확인해 jipsa deploy why "{name}" "사유"로 화살표마다 한 줄씩 "앞 → 뒤: 어기면 깨지는 것"을 적어 주세요. 순서가 틀렸으면 고치기 전에 알려 주세요.',
                    )
              )
                .replaceAll("{name}", deploy.name)
                .replace("{order}", order)
                .replace("{why}", why.replaceAll("\n", " / "));
              if (picker.value) {
                await sendToConversation(work, picker, request);
                $("deploy-dialog").close();
              } else {
                await navigator.clipboard.writeText(request);
                picker.replaceWith(
                  element(
                    "span",
                    t("복사했습니다. 원하는 대화에 붙여넣으세요."),
                    "muted",
                  ),
                );
                send.remove();
              }
            } catch (e) {
              error(e);
            }
          },
          "primary",
        );
      picker.onchange = () => (send.textContent = sendLabel(picker));
      text.replaceWith(
        picker,
        send,
        button(t("취소"), drawDeployView, "deploy-why-edit"),
      );
      edit.remove();
      ask.remove();
    },
    "deploy-why-edit",
  );
  actions.append(ask);
  return row;
}
function linesOf(items) {
  const { edges, depth } = workFlow(items),
    linked = [...depth.keys()],
    layers = [];
  for (const [name, level] of depth) (layers[level] ||= []).push(name);
  const pairs = layers
    .slice(1)
    .reduce(
      (sum, layer, i) => sum + layer.length * (layers[i]?.length ?? 0),
      0,
    );
  if (
    edges.length === pairs &&
    edges.every((e) => depth.get(e.to) === depth.get(e.from) + 1)
  )
    return layers.length ? [layers] : [];
  const paths = [],
    walk = (path) => {
      const next = edges.filter((e) => e.from === path.at(-1));
      if (!next.length) paths.push(path.map((name) => [name]));
      for (const { to } of next) if (!path.includes(to)) walk([...path, to]);
    };
  for (const name of linked)
    if (!edges.some((e) => e.to === name)) walk([name]);
  return paths;
}
function workFlow(items, color, deploy) {
  const work = items[0].work_id,
    edges = edgesOf(items, deploy).map((edge) => ({ ...edge, work })),
    names = servicesOf(items),
    linked = names.filter((name) =>
      edges.some((e) => e.from === name || e.to === name),
    ),
    depth = new Map(linked.map((name) => [name, 0]));
  for (let i = 0; i < linked.length; i++)
    for (const { from, to } of edges)
      if (
        depth.get(to) < depth.get(from) + 1 &&
        depth.get(from) < linked.length
      )
        depth.set(to, depth.get(from) + 1);
  return {
    edges,
    depth,
    free: names.filter((name) => !linked.includes(name)),
    colors: new Map([[work, color]]),
  };
}
function afterList(deploy, flow, work) {
  const list = element("div", undefined, "deploy-chain vertical");
  for (const service of flow.free)
    list.append(serviceChip(deploy, service, true, work));
  for (const [service] of [...flow.depth].sort((a, b) => a[1] - b[1])) {
    const chip = serviceChip(deploy, service, false, work),
      before = [
        ...new Set(
          flow.edges.filter((e) => e.to === service).map((e) => e.from),
        ),
      ];
    if (before.length)
      chip.append(
        element(
          "small",
          uiLanguage === "en"
            ? "after " + before.join(" · ")
            : before.join(" · ") + " 다음",
          "deploy-after",
        ),
      );
    list.append(chip);
  }
  return list;
}
function workChain(deploy, items, color) {
  const flow = workFlow(items, color, deploy.items),
    work = items[0].work_id,
    box = element("div", undefined, "deploy-chains"),
    loose = element("div", undefined, "deploy-chain");
  if (flow.depth.size)
    box.append(flowGraph(deploy, [...flow.depth.keys()], flow, false, work));
  for (const name of flow.free)
    loose.append(serviceChip(deploy, name, true, work));
  if (flow.free.length) box.append(loose);
  return box;
}
function workOrders(deploy, flow, editable) {
  const box = foldable(
    "works " + deploy.id,
    element("strong", t("업무별 배포 순서")),
    element("small", t("업무마다 정한 순서와 이유")),
  );
  box.classList.add("deploy-works");
  for (const [work, items] of byWork(deploy.items)) {
    const row = element("div", undefined, "deploy-work-order"),
      name = element("strong"),
      why = orderWhy(deploy, work, items, editable);
    name.append(dot(flow.colors.get(work)), workLink(work));
    row.append(name, workChain(deploy, items, flow.colors.get(work)));
    if (why) row.append(why);
    box.append(row);
  }
  return box;
}
function itemActions(item) {
  if (item.kind !== "loose") {
    const go = button(
      t("보드에서 보기"),
      () => {
        $("deploy-dialog").close();
        locateTask(item.work_id, item.number).catch(error);
      },
      "deploy-go",
    );
    go.title = itemLabel(item) + " " + item.title;
    return go;
  }
  if (!item.link) return null;
  const link = button(
    t("링크 열기"),
    () => window.jipsa.open(item.link).catch(error),
    "deploy-go",
  );
  link.title = item.link;
  return link;
}
function itemServices(deploy, item, commits) {
  const line = element("div", undefined, "deploy-item-services"),
    present = servicesOf(deploy.items),
    stepped = [...item.services]
      .filter((service) => service.step !== null)
      .sort((a, b) => a.step - b.step),
    entry = (service) => {
      const part = element(
        "span",
        undefined,
        "deploy-item-service " + serviceState(deploy, service.service),
      );
      const after = (service.after ?? []).filter((name) =>
        present.includes(name),
      );
      if (after.length)
        part.append(
          element(
            "small",
            uiLanguage === "en"
              ? "after " + after.join(" · ")
              : after.join(" · ") + " 다음",
            "deploy-any",
          ),
        );
      else if (service.step === null)
        part.append(element("small", t("언제든"), "deploy-any"));
      part.append(element("span", service.service));
      if (commits)
        part.append(
          service.merge_commit
            ? element("code", service.merge_commit, "deploy-commit")
            : element("small", t("커밋 없음"), "deploy-commit-empty"),
        );
      return part;
    };
  stepped.forEach((service, i) => {
    if (i)
      line.append(
        element(
          "span",
          service.step === stepped[i - 1].step ? "·" : "→",
          "deploy-arrow",
        ),
      );
    line.append(entry(service));
  });
  for (const service of item.services.filter((s) => s.step === null))
    line.append(entry(service));
  return line;
}
function noteLines(text) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const row = element("div", undefined, "dn-line");
      row.append(element("span", line));
      return row;
    });
}
function noted(deploy) {
  return deploy.items.filter((item) => item.deploy_note);
}
function noteCount(deploy) {
  return noted(deploy).reduce(
    (sum, item) => sum + noteLines(item.deploy_note).length,
    0,
  );
}
function deployNotes(deploy) {
  const items = noted(deploy);
  if (!items.length) return [];
  const box = element("section", undefined, "dn-summary");
  box.append(element("h4", "⚠ " + t("배포 노트") + " " + noteCount(deploy)));
  for (const item of items)
    for (const line of noteLines(item.deploy_note)) {
      line.append(
        cardLink(
          item,
          element("small", workName(item.work_id) + " · " + itemLabel(item)),
        ),
      );
      box.append(line);
    }
  return [box];
}
function itemRow(deploy, item, cls, work, color) {
  const row = element("div", undefined, cls + " " + item.state),
    head = element("div", undefined, "deploy-item-head"),
    go = itemActions(item);
  row.dataset.item = item.work_id + " " + item.number;
  if (work)
    head.append(dot(color), ...(item.work_id ? [workLink(item.work_id)] : []));
  head.append(
    cardLink(item, itemMark(item, "small"), element("strong", item.title)),
  );
  if (item.ticket) head.append(element("span", item.ticket, "deploy-ticket"));
  head.append(element("span", itemText(item), "deploy-badge " + item.state));
  if (go) head.append(go);
  if (!deploy.closed_at && !item.derived) {
    const leave = button(
      t("배포에서 빼기"),
      async () => {
        if (!leave.classList.contains("sure")) {
          leave.classList.add("sure");
          leave.textContent = t("정말 빼기");
          return;
        }
        try {
          await rpc("deploy_leave", {
            deploy: deploy.id,
            work_id: item.work_id,
            number: item.number,
          });
          await refreshDeploys();
          drawDeployView();
        } catch (e) {
          error(e);
        }
      },
      "deploy-leave",
    );
    leave.title = t(
      "이번에 안 나가는 항목을 배포에서 뺍니다. 카드에 기록이 남습니다.",
    );
    head.append(leave);
  }
  row.append(head, itemServices(deploy, item, !work));
  if (item.deploy_note) {
    const notes = element("div", undefined, "dn-item");
    notes.append(...noteLines(item.deploy_note));
    row.append(notes);
  }
  return row;
}
function itemList(deploy, flow) {
  const list = element("div", undefined, "deploy-items");
  for (const [work, items] of byWork(deploy.items)) {
    const title = element("h3"),
      section = foldable("list " + deploy.id + " " + work, title),
      box = tinted(
        element("div", undefined, "deploy-item-box"),
        flow.colors.get(work),
      ),
      stories = [];
    title.append(
      dot(flow.colors.get(work)),
      workLink(work),
      element(
        "small",
        deployStateName("deployed") +
          " " +
          items.filter((item) => item.state === "deployed").length +
          " / " +
          items.length,
      ),
    );
    for (const { item, child } of storyFirst(deploy, items)) {
      const row = itemRow(
        deploy,
        item,
        "deploy-item-row" + (child ? " child" : ""),
      );
      if (item.kind === "story")
        stories.push({ number: item.number, row, children: [] });
      else if (child) stories.at(-1).children.push(row);
      box.append(row);
    }
    for (const { number, row, children } of stories)
      if (children.length)
        storyFold(
          row,
          children,
          "list-story " + deploy.id + " " + work + " " + number,
        );
    section.append(box);
    list.append(section);
  }
  return list;
}
function itemColumns(deploy, flow) {
  const board = element("div", undefined, "deploy-columns");
  for (const [states, label] of [
    [["pending"], deployStateName("pending")],
    [["partial"], deployStateName("partial")],
    [["deployed"], deployStateName("deployed")],
    [
      ["delayed", "rolled_back"],
      deployStateName("delayed") + " · " + deployStateName("rolled_back"),
    ],
  ]) {
    const column = element("section", undefined, "deploy-column " + states[0]),
      items = deploy.items.filter((item) => states.includes(item.state)),
      head = element("h3", label);
    head.append(element("small", String(items.length)));
    column.append(head);
    for (const item of items)
      column.append(
        itemRow(
          deploy,
          item,
          "deploy-post",
          true,
          flow.colors.get(item.work_id),
        ),
      );
    board.append(column);
  }
  return board;
}
function progress(deploy) {
  const names = servicesOf(deploy.items),
    bar = element("div", undefined, "deploy-progress"),
    count = (state) =>
      names.filter((name) => serviceState(deploy, name) === state).length,
    text = [
      t("서비스") + " " + count("deployed") + " / " + names.length,
      count("delayed") && deployStateName("delayed") + " " + count("delayed"),
      count("rolled_back") &&
        deployStateName("rolled_back") + " " + count("rolled_back"),
    ]
      .filter(Boolean)
      .join(" · "),
    track = element("div");
  for (const state of ["deployed", "pending", "delayed", "rolled_back"])
    for (let i = count(state); i > 0; i--)
      track.append(element("i", "", state));
  bar.append(track, element("small", text));
  return bar;
}
function deployBlock(deploy) {
  const block = element("details", undefined, "deploy"),
    summary = element("summary"),
    name = button(deploy.name, () => openDeployView(deploy.id), "deploy-name"),
    flow = flows(deploy),
    orders = element("div", undefined, "deploy-orders"),
    whole = foldable("rail whole " + deploy.id, element("small", t("전체"))),
    wholeList = afterList(deploy, {
      ...flow,
      depth: new Map(
        [...flow.depth].filter(([name]) => !flow.free.includes(name)),
      ),
    });
  block.dataset.deploy = deploy.id;
  name.title = t("배포 보기");
  name.setAttribute("aria-haspopup", "dialog");
  name.addEventListener("click", (event) => event.preventDefault());
  const notes = noteCount(deploy);
  summary.append(
    name,
    ...(notes ? [element("span", "⚠ " + notes, "dn-count")] : []),
    element(
      "span",
      shownState(deploy)[0],
      "deploy-state " + shownState(deploy)[1],
    ),
    element(
      "small",
      [
        deploy.planned_on && deploy.planned_on.slice(5).replace("-", "."),
        deploy.closed_at && shortTime(deploy.closed_at),
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  );
  if (deploy.closed_at && deploy.note)
    summary.append(element("small", deploy.note, "deploy-note"));
  whole.append(wholeList);
  orders.append(
    element(
      "p",
      t("전체 배포 순서") + " · " + t("서비스") + " " + flow.depth.size,
    ),
    whole,
    element("p", t("업무별 배포 순서")),
  );
  for (const [work, items] of byWork(deploy.items)) {
    const title = element("small");
    title.append(dot(flow.colors.get(work)), workName(work));
    const group = tinted(
        foldable("rail " + deploy.id + " " + work, title),
        flow.colors.get(work),
      ),
      chain = afterList(
        deploy,
        workFlow(items, flow.colors.get(work), deploy.items),
        work,
      );
    group.append(chain);
    orders.append(group);
  }
  block.append(
    summary,
    progress(deploy),
    orders,
    element("p", t("업무별 배포 항목"), "deploy-rail-title"),
  );
  for (const [work, items] of byWork(deploy.items)) {
    const title = element("small"),
      left = items.filter(deployWaiting).length;
    title.append(dot(flow.colors.get(work)), workName(work));
    const group = tinted(
      foldable(
        "items " + deploy.id + " " + work,
        title,
        left && element("small", deployStateName("pending") + " " + left),
      ),
      flow.colors.get(work),
    );
    block.append(group);
    const stories = [];
    for (const { item, child } of storyFirst(deploy, items)) {
      const row = button(
        "",
        () =>
          (item.kind === "loose"
            ? item.link && window.jipsa.open(item.link)
            : openWorkTask(item.work_id, item.number)
          )?.catch?.(error),
        "deploy-item" + (child ? " child" : ""),
      );
      const meta = element("span", undefined, "deploy-item-meta");
      meta.append(
        itemMark(item, "b"),
        ...(item.ticket
          ? [element("small", item.ticket, "deploy-ticket")]
          : []),
        serviceLine(deploy, item),
      );
      row.append(
        element("span", item.title, "deploy-item-title"),
        element("small", itemText(item), item.state),
        meta,
      );
      row.title = itemLabel(item) + " " + item.title;
      if (item.kind === "story")
        stories.push({ number: item.number, row, children: [] });
      else if (child) stories.at(-1).children.push(row);
      group.append(row);
    }
    for (const { number, row, children } of stories)
      if (children.length)
        storyFold(
          row,
          children,
          "story " + deploy.id + " " + work + " " + number,
        );
  }
  return block;
}
function drawDeploys() {
  const host = $("deploys"),
    signature = JSON.stringify([
      deployList,
      (listing.works || []).map((work) => [work.id, work.title]),
      uiLanguage,
    ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.hidden = !deployList.length;
  const open = deployList.filter((deploy) => !deploy.closed_at),
    past = deployList.filter((deploy) => deploy.closed_at),
    pending = open
      .flatMap((deploy) => deploy.items)
      .filter(deployWaiting).length;
  $("deploys-count").textContent = String(open.length);
  $("deploys-extra").textContent = pending
    ? deployStateName("pending") + " " + pending
    : open.length
      ? ""
      : t("지난 배포") + " " + past.length;
  $("deploys-extra").className = pending ? "pending" : "";
  const fold = (deploy) => {
    const block = deployBlock(deploy),
      key = "deploy " + deploy.id;
    block.open = folded.has(key);
    block.ontoggle = () => {
      if (block.open) folded.add(key);
      else folded.delete(key);
      keepFolds();
    };
    return block;
  };
  const blocks = [];
  blocks.push(...open.map(fold));
  if (past.length) {
    const group = element("details", undefined, "deploys-past"),
      head = element("summary");
    head.append(
      element("span", t("지난 배포")),
      element("span", String(past.length)),
    );
    group.open = folded.has("past");
    group.ontoggle = () => {
      if (group.open) folded.add("past");
      else folded.delete("past");
      keepFolds();
    };
    group.append(head, ...past.map(fold));
    blocks.push(group);
  }
  $("deploys-list").replaceChildren(...blocks);
}
function typing() {
  return [
    ...$("deploy-dialog").querySelectorAll(
      "textarea, input:not([type=checkbox])",
    ),
  ].some(typed);
}
export async function refreshDeploys() {
  const { deploys } = await rpc("deploy_list"),
    changed = JSON.stringify(deploys) !== JSON.stringify(deployList),
    dialog = $("deploy-dialog");
  deployList = deploys;
  drawDeploys();
  if (changed) {
    draw();
    drawTaskColumns();
  }
  if (
    dialog.open &&
    dialog.dataset.drawn !==
      JSON.stringify(deployList.find((deploy) => deploy.id === viewing)) &&
    !typing()
  )
    drawDeployView();
}
async function refuseIfChanged(deploy, field) {
  await refreshDeploys();
  const latest = deployList.find((item) => item.id === deploy.id);
  if (!latest || field(latest) === field(deploy)) return;
  drawDeployView();
  throw Error(
    t(
      "그 사이 배포가 바뀌어 저장하지 못했습니다. 바뀐 내용을 보고 다시 적어 주세요",
    ),
  );
}
function chip(deploy, state, text) {
  const mark = pressable(
    element("span", undefined, "deploy-chip " + state),
    () => openDeployView(deploy.id),
  );
  mark.append(element("span", deploy.name), element("span", text));
  mark.title = t("배포 창 열기");
  return mark;
}
export function deployChip(work, number) {
  for (const deploy of deployList) {
    const item = deploy.items.find(
      (item) => item.work_id === work && item.number === number,
    );
    if (item) return chip(deploy, item.state, itemText(item));
  }
  return null;
}
export function storyDeploys(work, number) {
  const of = (deploy) =>
      deploy.items.filter(
        (item) =>
          item.work_id === work &&
          (item.number === number || item.story === number),
      ),
    carrying = deployList.filter((deploy) => of(deploy).length),
    open = carrying.filter((deploy) => !deploy.closed_at);
  return (open.length ? open : carrying.slice(0, 1)).flatMap((deploy) => {
    const head = storyHead(deploy, of(deploy));
    return [
      serviceLine(deploy, head),
      chip(deploy, head.state, itemText(head)),
    ];
  });
}
export function deployMarks(work) {
  return deployList.flatMap((deploy) =>
    deploy.items
      .filter((item) => item.work_id === work)
      .map((item) => [deploy.name, item.number, item.state]),
  );
}
export function hasOpenDeploy(work) {
  return deployList.some(
    (deploy) =>
      !deploy.closed_at && deploy.items.some((item) => item.work_id === work),
  );
}
export function workDeployTags(work) {
  if (!work.show_deploy_tag) return null;
  const chips = deployList
    .filter((deploy) => !deploy.closed_at)
    .flatMap((deploy) => {
      const items = deploy.items.filter((item) => item.work_id === work.id);
      return items.length
        ? [chip(deploy, deployItemsState(items), stateText(items))]
        : [];
    });
  if (!chips.length) return null;
  const tags = element("div", undefined, "work-deploys");
  tags.append(...chips);
  return tags;
}
export function openDeployView(id) {
  if (!deployList.some((deploy) => deploy.id === id))
    return error(Error(t("배포를 찾을 수 없습니다")));
  viewing = id;
  confirming = false;
  deleting = false;
  drawDeployView();
  $("deploy-dialog").showModal();
}
function copyButton(label, text) {
  const copy = button(label, async () => {
    try {
      await navigator.clipboard.writeText(text());
      copy.textContent = t("복사했습니다");
      setTimeout(() => (copy.textContent = label), 1500);
    } catch (e) {
      error(e);
    }
  });
  return copy;
}
function releaseNote(deploy) {
  const edges = edgesOf(deploy.items),
    depth = new Map(),
    levelOf = (service) => {
      if (!depth.has(service))
        depth.set(
          service,
          Math.max(
            0,
            ...edges
              .filter((edge) => edge.to === service)
              .map((edge) => levelOf(edge.from) + 1),
          ),
        );
      return depth.get(service);
    },
    levels = [],
    free = servicesOf(deploy.items).filter(
      (service) =>
        !edges.some((edge) => edge.from === service || edge.to === service),
    );
  for (const service of servicesOf(deploy.items).filter(
    (service) => !free.includes(service),
  ))
    (levels[levelOf(service)] ??= []).push(
      service +
        edges
          .filter((edge) => edge.to === service)
          .map((edge) => edge.from)
          .join(" · ")
          .replace(
            /^(.+)$/,
            (from) =>
              " (" + t("{service} 다음").replace("{service}", from) + ")",
          ),
    );
  const works = [...byWork(deploy.items).keys()].filter(Boolean),
    reasons = works.filter((work) => deploy.orders?.[work]),
    lines = [
      "*" +
        deploy.name +
        "*" +
        (deploy.planned_on ? " · " + t("예정") + " " + deploy.planned_on : ""),
      "",
      "*" + t("나가는 순서") + "*",
      ...levels.map((names, i) => i + 1 + ". " + names.join(", ")),
      ...(free.length ? [t("언제든") + ": " + free.join(", ")] : []),
    ];
  if (reasons.length) {
    lines.push("", "*" + t("순서 이유") + "*");
    for (const work of reasons) {
      if (works.length > 1) lines.push("*" + workName(work) + "*");
      for (const line of deploy.orders[work].split("\n").filter(Boolean))
        lines.push("• " + line);
    }
  }
  lines.push("", "*" + t("항목") + "*");
  const entry = (item, indent) =>
    indent +
    (indent ? "◦ " : "• ") +
    [
      (item.work_id ? "#" + item.number : item.key) +
        " " +
        item.title +
        (item.why ? " — " + item.why.replaceAll("\n", " ") : ""),
      item.services
        .map((s) => s.service + " " + (s.merge_commit ?? ""))
        .join(", "),
      ...(item.prs ?? []),
      item.link,
      item.deploy_note &&
        t("배포 노트") + ": " + item.deploy_note.replaceAll("\n", " / "),
    ]
      .filter(Boolean)
      .join(" · ");
  for (const [work, items] of byWork(deploy.items)) {
    if (works.length > 1 || !work) lines.push("*" + workName(work) + "*");
    const stories = [...new Set(items.map((item) => item.story_title ?? ""))];
    for (const story of stories) {
      if (story) lines.push("• " + story);
      for (const item of items.filter(
        (item) => (item.story_title ?? "") === story,
      ))
        lines.push(entry(item, story ? "    " : ""));
    }
  }
  return lines.join("\n");
}
function looseForm(deploy) {
  const box = element("details", undefined, "deploy-loose-form"),
    form = element("form"),
    services = element("input"),
    note = element("input"),
    link = element("input"),
    message = element("small", "", "deploy-loose-error");
  box.append(element("summary", t("＋ 카드 없이 서비스 넣기")));
  services.placeholder = t("서비스[:앞선 서비스]@머지 커밋, 여러 개는 쉼표로");
  note.placeholder = t("한 줄 설명 (예: ABC-123 다른 사람 PR)");
  link.placeholder = t("PR이나 Jira 링크 (Optional)");
  services.required = note.required = true;
  link.type = "url";
  services.setAttribute("aria-label", t("서비스"));
  note.setAttribute("aria-label", t("설명"));
  link.setAttribute("aria-label", t("링크"));
  form.onsubmit = async (event) => {
    event.preventDefault();
    try {
      await rpc("deploy_add_loose", {
        deploy: deploy.id,
        services: services.value.split(/[\s,]+/).filter(Boolean),
        note: note.value,
        link: link.value,
      });
      await refreshDeploys();
      drawDeployView();
    } catch (e) {
      message.textContent = t(e.message);
    }
  };
  const submit = element("button", t("넣기"), "primary");
  submit.type = "submit";
  form.append(services, note, link, submit, message);
  box.append(form);
  return box;
}
async function closeDeploy(id, confirmed) {
  await rpc("deploy_close", { deploy: id, confirmed });
  $("deploy-dialog").close();
  await refreshDeploys();
}
function renameOnClick(heading, deploy) {
  heading.classList.add("deploy-rename");
  heading.title = t("눌러서 이름 바꾸기");
  heading.onclick = () => {
    const input = element("input", undefined, "deploy-rename-input");
    input.value = deploy.name;
    input.maxLength = deployNameMaxLength;
    input.setAttribute("aria-label", t("배포 이름"));
    let done = false;
    const save = async () => {
      if (done) return;
      done = true;
      try {
        if (input.value.trim() && input.value.trim() !== deploy.name) {
          await refuseIfChanged(deploy, (latest) => latest.name);
          await rpc("deploy_rename", { deploy: deploy.id, name: input.value });
        }
        await refreshDeploys();
        drawDeployView();
      } catch (e) {
        drawDeployView();
        error(e);
      }
    };
    input.onkeydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        done = true;
        drawDeployView();
      }
      if (event.key === "Enter" && !event.isComposing) save();
    };
    input.onblur = save;
    heading.replaceWith(input);
    input.focus();
    input.select();
  };
}
function drawDeployView() {
  const dialog = $("deploy-dialog"),
    deploy = deployList.find((item) => item.id === viewing);
  if (!deploy) {
    if (dialog.open) dialog.close();
    return;
  }
  dialog.dataset.drawn = JSON.stringify(deploy);
  const editable = !deploy.closed_at,
    left = deploy.items.filter(deployWaiting),
    flow = flows(deploy),
    header = element("header", undefined, "deploy-view-head"),
    titled = element("div"),
    heading = element("h2", deploy.name),
    views = element("div", undefined, "deploy-views"),
    dismiss = button("×", () => dialog.close(), "deploy-view-dismiss"),
    body = element("div", undefined, "deploy-view-body"),
    scroll = dialog.querySelector(".deploy-view-body")?.scrollTop ?? 0;
  heading.id = "deploy-dialog-title";
  if (editable) renameOnClick(heading, deploy);
  titled.append(
    heading,
    element(
      "span",
      [
        deploy.planned_on &&
          t("예정") + " " + deploy.planned_on.slice(5).replace("-", "."),
        t("업무") +
          " " +
          [...byWork(deploy.items).keys()].filter(Boolean).length,
        t("항목") + " " + deploy.items.length,
        deploy.closed_at && t("닫힘") + " " + shortTime(deploy.closed_at),
        deploy.note,
      ]
        .filter(Boolean)
        .join(" · "),
      "deploy-view-meta",
    ),
  );
  if (editable) {
    const when = element("label", t("예정일"), "deploy-date"),
      pick = dateBox(deploy.planned_on);
    pick.onkeydown = (event) => {
      if (event.key === "Enter") pick.blur();
    };
    pick.onblur = async () => {
      if (pick.value === (deploy.planned_on ?? "")) return;
      try {
        await refuseIfChanged(deploy, (latest) => latest.planned_on);
        await rpc("deploy_date", { deploy: deploy.id, date: pick.value });
        await refreshDeploys();
        drawDeployView();
      } catch (e) {
        error(e);
      }
    };
    when.append(pick);
    titled.append(when);
  }
  for (const [mode, label] of [
    ["list", t("목록")],
    ["columns", t("칸")],
  ]) {
    const pick = button(label, () => {
      viewMode = mode;
      localStorage.setItem("jipsa.deployView", mode);
      drawDeployView();
    });
    pick.setAttribute("aria-pressed", String(viewMode === mode));
    views.append(pick);
  }
  dismiss.setAttribute("aria-label", t("배포 보기 닫기"));
  header.append(
    titled,
    progress(deploy),
    views,
    copyButton(t("링크 복사"), () => deployLinkOf(deploy.id)),
    copyButton(t("릴리즈 노트 복사"), () => releaseNote(deploy)),
  );
  if (editable)
    header.append(
      button(
        t("배포 닫기"),
        async () => {
          if (!left.length) return closeDeploy(deploy.id, false);
          confirming = true;
          drawDeployView();
        },
        "deploy-close",
      ),
    );
  header.append(
    button(
      t("배포 지우기"),
      () => {
        deleting = true;
        drawDeployView();
      },
      "deploy-delete",
    ),
    dismiss,
  );
  body.append(
    ...deployNotes(deploy),
    wholeOrder(deploy, flow, editable),
    workOrders(deploy, flow, editable),
    viewMode === "columns" ? itemColumns(deploy, flow) : itemList(deploy, flow),
  );
  if (editable) body.append(looseForm(deploy));
  dialog.replaceChildren(header, body);
  body.scrollTop = scroll;
  if (deleting) {
    const ask = element("section", undefined, "deploy-confirm"),
      bottom = element("div", undefined, "deploy-confirm-bottom");
    ask.setAttribute("role", "alertdialog");
    bottom.append(
      element("small", t("스토리·카드는 그대로 남습니다.")),
      button(t("취소"), () => {
        deleting = false;
        drawDeployView();
      }),
      button(
        t("지우기"),
        async () => {
          try {
            await rpc("deploy_delete", { deploy: deploy.id, confirmed: true });
            $("deploy-dialog").close();
            await refreshDeploys();
          } catch (e) {
            error(e);
          }
        },
        "primary danger",
      ),
    );
    ask.append(
      element("strong", t("배포 지우기")),
      element(
        "p",
        uiLanguage === "en"
          ? `Delete "${deploy.name}" and its ${deploy.items.length} item(s)? This cannot be undone.`
          : `"${deploy.name}"과 항목 ${deploy.items.length}개를 지울까요? 되돌릴 수 없습니다.`,
      ),
      bottom,
    );
    dialog.append(ask);
    return;
  }
  if (!editable || !confirming || !left.length) return;
  const confirm = element("section", undefined, "deploy-confirm"),
    bottom = element("div", undefined, "deploy-confirm-bottom"),
    labels = left.map((item) => itemLabel(item) + " " + item.title).join(", ");
  confirm.setAttribute("role", "alertdialog");
  bottom.append(
    element("small", t("닫아도 이 항목은 다 나가지 않은 상태로 남습니다.")),
    button(t("취소"), () => {
      confirming = false;
      drawDeployView();
    }),
    button(t("닫기"), () => closeDeploy(deploy.id, true), "primary"),
  );
  confirm.append(
    element("strong", t("남은 항목 확인")),
    element(
      "p",
      uiLanguage === "en"
        ? `${left.length} item(s) still have services not deployed (${labels}). Close anyway?`
        : `서비스가 다 나가지 않은 항목 ${left.length}개(${labels})가 있습니다. 그래도 닫을까요?`,
    ),
    bottom,
  );
  dialog.append(confirm);
}
escapeTakesBackTyping($("deploy-dialog"));
$("deploy-dialog").oncancel = (event) => {
  if (
    !confirming &&
    !deleting &&
    !$("deploy-dialog").querySelector(".deploy-leave.sure, .deploy-why select")
  )
    return;
  event.preventDefault();
  confirming = deleting = false;
  drawDeployView();
};
exposeToScripts({ refreshDeploys });
