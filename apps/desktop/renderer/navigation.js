import {
  $,
  button,
  dragStarted,
  element,
  error,
  exposeToScripts,
  listing,
} from "./common.js";
import { t } from "./i18n.js";
import { draw } from "./workspace.js";
let navigationDrag = null;
let navigationHover = null;
export function navigationUnhover() {
  navigationHover = null;
  for (const row of document.querySelectorAll(".navigation-row.hover"))
    row.classList.remove("hover");
}
export function navigationStored(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value)
      ? [...new Set(value.filter((id) => typeof id === "string"))]
      : [];
  } catch {
    return [];
  }
}
export function toggleStored(key, value) {
  const next = new Set(navigationStored(key));
  if (next.has(value)) next.delete(value);
  else next.add(value);
  localStorage.setItem(key, JSON.stringify([...next]));
}
export function navigationOrder(items, key, identify = (item) => item.id) {
  const saved = navigationStored(key);
  const known = new Set(saved);
  const added = items.map(identify).filter((id) => !known.has(id));
  const order = [...saved, ...added];
  if (added.length) localStorage.setItem(key, JSON.stringify(order));
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...items].sort(
    (a, b) => rank.get(identify(a)) - rank.get(identify(b)),
  );
}

function navigationMove(ids, source, target, after) {
  if (source === target || !ids.includes(source) || !ids.includes(target))
    return null;
  const next = ids.filter((id) => id !== source);
  next.splice(next.indexOf(target) + Number(after), 0, source);
  return next;
}
export function navigationSaveOrder(key, ids, source, target, after) {
  const next = navigationMove(ids, source, target, after);
  if (!next) return false;
  localStorage.setItem(
    key,
    JSON.stringify([
      ...next,
      ...navigationStored(key).filter((id) => !next.includes(id)),
    ]),
  );
  return true;
}
export function navigationBusy() {
  const menu = document.querySelector(".navigation-menu:popover-open");
  return (
    !!navigationDrag ||
    (!!menu &&
      (!menu.dataset.version ||
        String(
          listing.works?.find((w) => w.id === menu.dataset.work)?.version,
        ) === menu.dataset.version))
  );
}
export function navigationMenu(label, trigger = "⋯", prepare = null) {
  const menu = element("div", undefined, "session-menu navigation-menu");
  menu.setAttribute("popover", "auto");
  menu.setAttribute("role", "menu");
  let pressedOpen = false;
  const more = button(
    trigger,
    () => {
      if (pressedOpen) {
        pressedOpen = false;
        return;
      }
      if (prepare && !prepare(menu)) return;
      const rect = more.getBoundingClientRect(),
        above = rect.top - 12,
        below = innerHeight - rect.bottom - 12;
      menu.style.left =
        Math.max(8, Math.min(rect.left, innerWidth - 210)) + "px";
      menu.style.maxHeight = "";
      menu.showPopover();
      const upward = menu.offsetHeight > below && above > below;
      menu.style.maxHeight = (upward ? above : below) + "px";
      menu.style.top =
        (upward ? rect.top - 4 - menu.offsetHeight : rect.bottom + 4) + "px";
    },
    "navigation-more",
  );
  more.onpointerdown = () => (pressedOpen = menu.matches(":popover-open"));
  more.title = label;
  more.setAttribute("aria-label", label);
  more.setAttribute("aria-haspopup", "menu");
  return { menu, more };
}
export function navigationAction(menu, label, run) {
  const action = button(label, async () => {
    menu.hidePopover();
    await run();
  });
  action.setAttribute("role", "menuitem");
  menu.append(action);
  return action;
}
export function navigationDragStart(drag) {
  navigationDrag = drag;
  return drag;
}
export function navigationDragEnd() {
  navigationDrag = null;
  for (const node of document.querySelectorAll("[data-dragging]"))
    delete node.dataset.dragging;
  for (const node of document.querySelectorAll("[data-drop]"))
    delete node.dataset.drop;
}
export function navigationAttach(
  row,
  menu,
  { key, group = key, id, ids, into = null, intoGroup = "", out = null },
) {
  row.classList.add("navigation-row");
  row.classList.toggle("hover", navigationHover === id);
  row.onpointerenter = () => {
    navigationUnhover();
    navigationHover = id;
    row.classList.add("hover");
  };
  row.onpointerleave = navigationUnhover;
  row.dataset.navigationGroup = group;
  row.dataset.navigationId = id;
  const updateTarget = (event) => {
    const drag = navigationDrag;
    if (!drag || drag.id !== id || drag.group !== group) return;
    if (
      !drag.moved &&
      !dragStarted(event.clientX - drag.x, event.clientY - drag.y)
    )
      return;
    drag.moved = true;
    row.dataset.dragging = "true";
    for (const node of document.querySelectorAll("[data-drop]"))
      delete node.dataset.drop;
    drag.out =
      !!out &&
      !$("navigation").contains(
        document.elementFromPoint(event.clientX, event.clientY),
      );
    if (drag.out) out.move(event);
    else out?.leave();
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest(".navigation-row");
    drag.target = null;
    drag.into = undefined;
    if (
      target?.dataset.navigationGroup === group &&
      target.dataset.navigationId !== id
    ) {
      const rect = target.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      target.dataset.drop = after ? "after" : "before";
      drag.target = { id: target.dataset.navigationId, after };
    } else if (into) {
      const box = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest("[data-drop-into]");
      if (box?.dataset.dropGroup === intoGroup) {
        box.dataset.drop = "into";
        drag.into = box.dataset.dropInto;
      }
    }
    const rail = $("navigation"),
      bounds = rail.getBoundingClientRect();
    if (event.clientY < bounds.top + 40) rail.scrollTop -= 12;
    if (event.clientY > bounds.bottom - 40) rail.scrollTop += 12;
  };
  const cancel = () => {
    document.removeEventListener("pointermove", updateTarget);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
    document.removeEventListener("keydown", escape);
    window.removeEventListener("blur", cancel);
    out?.leave();
    navigationDragEnd();
  };
  const escape = (event) => {
    if (event.key === "Escape") cancel();
  };
  const finish = async (event) => {
    updateTarget(event);
    const target = navigationDrag?.target,
      inside = navigationDrag?.into,
      outside = navigationDrag?.out;
    if (navigationDrag?.moved) {
      const swallow = (click) => click.stopPropagation();
      row.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => row.removeEventListener("click", swallow, true));
    }
    cancel();
    try {
      if (outside) await out.drop(event);
      else if (
        target &&
        navigationSaveOrder(key, ids, id, target.id, target.after)
      )
        draw();
      else if (inside !== undefined) await into(inside);
    } catch (e) {
      error(e);
    }
  };
  row.onpointerdown = (event) => {
    if (
      event.button !== 0 ||
      event.target.closest("[popover], .navigation-more")
    )
      return;
    event.preventDefault();
    navigationDrag?.cancel?.();
    navigationDrag = {
      group,
      id,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      target: null,
      cancel,
    };
    document.addEventListener("pointermove", updateTarget);
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
  };
  menu.append(element("hr"));
  for (const { offset, text } of [
    { offset: -1, text: "위로 이동" },
    { offset: 1, text: "아래로 이동" },
  ]) {
    const target = ids[ids.indexOf(id) + offset];
    const action = navigationAction(menu, t(text), () => {
      if (navigationSaveOrder(key, ids, id, target, offset > 0)) draw();
    });
    action.disabled = !target;
  }
}
export function sessionNavigationGroup(s) {
  return (
    "jipsa.sessions.order." +
    (s.work_id || "unlinked") +
    "." +
    (s.hidden ? "hidden" : "visible")
  );
}
export function orderedSessions(sessions) {
  const groups = new Map();
  for (const session of sessions) {
    const key = sessionNavigationGroup(session);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(session);
  }
  return [...groups.values()].flatMap((items) =>
    navigationOrder(items, sessionNavigationGroup(items[0])),
  );
}
exposeToScripts({ navigationBusy }, {});
