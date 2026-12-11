import { dragStarted, element, error } from "../common.js";
import { taskColumnStatus } from "./views.js";

export function installTaskDrag(host, { read, save, draw, start }) {
  let drag = null;
  const board = host.closest("#task-board");
  const clearTarget = () => {
    drag?.target?.classList.remove("task-drop-target");
    if (drag) drag.target = null;
  };
  const clean = () => {
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    clearTarget();
    if (drag.capture.hasPointerCapture(drag.pointerId))
      drag.capture.releasePointerCapture(drag.pointerId);
    for (const source of drag.sources || [drag.source])
      source.classList.remove("task-drag-source");
    drag.paper?.remove();
    drag.line?.remove();
    document.body.classList.remove("task-dragging");
    drag = null;
  };
  const suppressClick = () => {
    const suppress = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener("click", suppress, true);
    setTimeout(() => document.removeEventListener("click", suppress, true), 0);
  };
  const cancel = () => {
    if (!drag) return;
    if (drag.paper) suppressClick();
    clean();
    draw();
  };
  const lineAt = (rect, y) => {
    drag.line.hidden = false;
    Object.assign(drag.line.style, {
      left: rect.left + 6 + "px",
      top: y + "px",
      width: Math.max(0, rect.width - 12) + "px",
    });
  };
  const taskDestination = (hit, event) => {
    const lane = hit.closest(".task-lane");
    if (!lane || lane.dataset.closed === "true") return null;
    const story = lane.dataset.story ? Number(lane.dataset.story) : null,
      list = drag.context.view === "list",
      target = list
        ? lane.querySelector(".task-list")
        : hit.closest(".task-column") ||
          (hit.closest(".task-lane-head") &&
            lane.querySelector(
              '.task-column[data-status="' + taskColumnStatus(drag.task) + '"]',
            ));
    if (!target) return null;
    const status =
      list || taskColumnStatus(drag.task) === target.dataset.status
        ? drag.task.status
        : target.dataset.status;
    const items = [
      ...target.querySelectorAll(list ? ".task-row" : ".task-card"),
    ].filter(
      (node) =>
        node !== drag.source &&
        node.dataset.status === status &&
        node.getClientRects().length,
    );
    const before = items.find((node) => {
      const rect = node.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2;
    });
    const shown = target.getClientRects().length ? target : lane,
      rect = shown.getBoundingClientRect(),
      last = items.at(-1),
      head = target.querySelector(
        list ? ".task-list-head" : ".task-column-head",
      ),
      y = before
        ? before.getBoundingClientRect().top - 3
        : last
          ? last.getBoundingClientRect().bottom + 3
          : head?.getClientRects().length
            ? head.getBoundingClientRect().bottom + 6
            : rect.top + 8;
    lineAt(rect, Math.min(rect.bottom - 4, y));
    drag.target = list ? lane : shown;
    return {
      work_id: drag.context.work,
      number: drag.task.number,
      status,
      story,
      ...(before ? { before: Number(before.dataset.task) } : {}),
    };
  };
  const attentionDestination = (hit, event) => {
    const group = hit.closest(".task-attention");
    if (
      group !== drag.group ||
      group.closest(".task-lane").dataset.closed === "true"
    )
      return null;
    const blocks = [];
    for (const item of group.querySelectorAll(
      ":scope > .task-attention-item",
    )) {
      const number = Number(item.dataset.attentionTask);
      if (number === drag.task.number) continue;
      const last = blocks.at(-1);
      if (last?.number === number) last.last = item;
      else blocks.push({ number, first: item, last: item });
    }
    const at = blocks.findIndex(
        ({ first, last }) =>
          event.clientY <
          (first.getBoundingClientRect().top +
            last.getBoundingClientRect().bottom) /
            2,
      ),
      before = at < 0 ? null : blocks[at],
      after = at < 0 ? blocks.at(-1) : blocks[at - 1],
      y = before
        ? before.first.getBoundingClientRect().top - 3
        : after
          ? after.last.getBoundingClientRect().bottom + 3
          : group.querySelector(":scope > summary").getBoundingClientRect()
              .bottom + 3;
    lineAt(group.getBoundingClientRect(), y);
    drag.target = group;
    return {
      work_id: drag.context.work,
      number: drag.task.number,
      after: after?.number ?? null,
      before: before?.number ?? null,
    };
  };
  const storyDestination = (hit, event) => {
    const lane = hit.closest(".task-lane");
    if (!lane || lane.dataset.closed === "true") return null;
    const lanes = [...host.querySelectorAll(".task-lane[data-story]")].filter(
      (node) =>
        node !== drag.source &&
        node.dataset.closed !== "true" &&
        node.getClientRects().length,
    );
    const before = lanes.find((node) => {
      const rect = node.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2;
    });
    const last = lanes.at(-1),
      rect = (before || last || lane).getBoundingClientRect();
    lineAt(rect, before ? rect.top - 3 : last ? rect.bottom + 3 : rect.top - 3);
    drag.target = before || last || lane;
    return {
      work_id: drag.context.work,
      number: drag.task.number,
      ...(before ? { before: Number(before.dataset.story) } : {}),
    };
  };
  const move = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.event = event;
    if (!drag.paper) {
      if (!dragStarted(event.clientX - drag.x, event.clientY - drag.y)) return;
      start();
      if (event.isTrusted) drag.capture.setPointerCapture(drag.pointerId);
      const rect = drag.source.getBoundingClientRect(),
        original = drag.story
          ? drag.source.querySelector(".task-lane-head")
          : drag.source;
      drag.paper = original.cloneNode(true);
      if (drag.attention) drag.paper.open = false;
      drag.paper.classList.add("task-drag-paper");
      drag.paper.removeAttribute("data-task");
      drag.paper.removeAttribute("data-attention-task");
      for (const node of [drag.paper, ...drag.paper.querySelectorAll("[id]")])
        node.removeAttribute("id");
      drag.paper.setAttribute("aria-hidden", "true");
      drag.paper.inert = true;
      drag.paper.style.width =
        Math.min(rect.width, drag.story ? 720 : rect.width) + "px";
      drag.offsetX = Math.min(
        drag.x - rect.left,
        drag.story ? 100 : rect.width - 8,
      );
      drag.offsetY = Math.min(drag.y - rect.top, 24);
      drag.line = element("div", undefined, "task-drop-line");
      drag.line.hidden = true;
      document.body.append(drag.paper, drag.line);
      drag.sources = drag.attention
        ? [
            ...drag.group.querySelectorAll(":scope > .task-attention-item"),
          ].filter(
            (item) => Number(item.dataset.attentionTask) === drag.task.number,
          )
        : [drag.source];
      for (const source of drag.sources)
        source.classList.add("task-drag-source");
      document.body.classList.add("task-dragging");
      drag.frame = requestAnimationFrame(scroll);
    }
    event.preventDefault();
    drag.paper.style.left = event.clientX - drag.offsetX + "px";
    drag.paper.style.top = event.clientY - drag.offsetY + "px";
    clearTarget();
    drag.line.hidden = true;
    drag.input = null;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (!hit || !host.contains(hit)) return;
    drag.input = drag.attention
      ? attentionDestination(hit, event)
      : drag.story
        ? storyDestination(hit, event)
        : taskDestination(hit, event);
    drag.target?.classList.add("task-drop-target");
  };
  const scroll = () => {
    if (!drag?.paper) return;
    const { clientX: x, clientY: y } = drag.event,
      rect = board.getBoundingClientRect(),
      columns = host.getBoundingClientRect(),
      delta = (point, start, end) =>
        point < start + 40 ? -12 : point > end - 40 ? 12 : 0;
    if (
      x >= rect.left &&
      x <= rect.right &&
      y >= rect.top &&
      y <= rect.bottom
    ) {
      const top = board.scrollTop,
        left = host.scrollLeft;
      board.scrollTop += delta(y, rect.top, rect.bottom);
      host.scrollLeft += delta(
        x,
        Math.max(rect.left, columns.left),
        Math.min(rect.right, columns.right),
      );
      if (top !== board.scrollTop || left !== host.scrollLeft) move(drag.event);
    }
    if (drag) drag.frame = requestAnimationFrame(scroll);
  };
  host.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    const head = event.target.closest(
        ".task-lane[data-story] > .task-lane-head",
      ),
      handle =
        event.target.closest(".task-story-handle") ||
        (head && !event.target.closest("select, input, textarea, a")
          ? head
          : null),
      attention = event.target.closest(".task-attention-item > summary"),
      source = handle
        ? handle.closest(".task-lane")
        : attention?.parentElement ||
          event.target.closest(".task-card[data-task], .task-row[data-task]");
    if (!source || !host.contains(source)) return;
    if (
      !handle &&
      event.target.closest("button, select, a, input") !== source &&
      event.target.closest("button, select, a, input")
    )
      return;
    const context = read(),
      number = Number(
        handle
          ? source.dataset.story
          : attention
            ? source.dataset.attentionTask
            : source.dataset.task,
      ),
      task = context.tasks.find((item) => item.number === number);
    if (!task) return;
    const capture = attention || source;
    drag = {
      source,
      capture,
      task,
      context,
      story: !!handle,
      attention: !!attention,
      group: attention?.closest(".task-attention"),
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  });
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.paper) {
      clean();
      return;
    }
    move(event);
    const input = drag.input;
    suppressClick();
    clean();
    if (input) save(input).catch(error);
    else draw();
  });
  document.addEventListener("pointercancel", cancel);
  document.addEventListener("keydown", (event) => {
    if (drag && event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  });
  addEventListener("blur", cancel);
  return {
    get active() {
      return !!drag;
    },
    cancel: clean,
  };
}
