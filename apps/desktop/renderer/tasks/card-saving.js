import { error, rpc, typed } from "../common.js";
import { t } from "../i18n.js";
import { refresh } from "../workspace.js";
import { refreshCardLists } from "./backlog.js";
import { refreshMyDecisions } from "./decisions.js";
import { refreshTaskBoard } from "./index.js";
import { openTaskCard } from "./card.js";
import { date } from "../time.js";
import { memosFor } from "../memos/index.js";
import { withTyping } from "./typing.mjs";
export function cardSaving(task, work, versions, dialog, paper, state) {
  let queue = Promise.resolve(),
    invalid = false;
  const memos = JSON.stringify(memosFor(work, task?.number)),
    others = (tasks) =>
      JSON.stringify(
        tasks
          .filter((item) => item.number !== task.number)
          .map((item) => [item.number, item.version]),
      );
  const refreshAll = () =>
    Promise.all([
      refreshTaskBoard(),
      refreshMyDecisions(),
      refreshCardLists(),
      refresh(),
    ]);
  const unsaved = () =>
    [...paper.querySelectorAll("textarea, input:not([type=checkbox])")].filter(
      typed,
    );
  paper.addEventListener("click", (event) => {
    const fold = event.target.closest("summary")?.parentElement;
    if (fold) fold.dataset.touched = "";
  });
  const read = async () => {
    const { tasks } = await rpc("task_list", { work_id: work });
    return {
      tasks,
      current: tasks.find((item) => item.number === task.number),
    };
  };
  const twin = (from) =>
    [...dialog.querySelectorAll("[data-field], [data-draft]")].find(
      (node) =>
        node.dataset.field === from.dataset.field &&
        node.dataset.draft === from.dataset.draft &&
        node.dataset.item === from.dataset.item,
    );
  const reopen = (draft) => {
    const opener = dialog.querySelector(`[data-opens="${draft}"]`);
    if (opener instanceof HTMLOptionElement) {
      opener.selected = true;
      opener.parentElement.dispatchEvent(new Event("change"));
    } else if (opener instanceof HTMLElement) opener.click();
  };
  const restore = (box, value = (drawn) => box.value) => {
    const from = box.closest("[data-field], [data-draft]");
    if (!from) return null;
    if (
      from.dataset.draft &&
      !(box instanceof HTMLSelectElement) &&
      !twin(from)
    )
      reopen(from.dataset.draft);
    const to = twin(from);
    for (
      let fold = to?.closest("details");
      fold;
      fold = fold.parentElement.closest("details")
    )
      fold.open = true;
    to?.querySelector(".paper-prose")?.click();
    const next = to?.querySelector("textarea") ?? to;
    if (next) {
      const drawn = next.value,
        kept = value(drawn);
      next.value = kept;
      if (next.value !== kept) next.value = drawn;
    }
    return next;
  };
  const show = (latest, refused = false, submitted) => {
    Object.assign(state, latest);
    if (!dialog.open || !paper.isConnected || !state.current) return;
    const scroll = dialog.scrollTop,
      typed = unsaved(),
      focused =
        paper.contains(document.activeElement) &&
        document.activeElement.matches("textarea, input, select") &&
        !typed.includes(document.activeElement)
          ? document.activeElement
          : null,
      drafts = [
        ...typed.filter((box) => box.dataset.draft),
        ...paper.querySelectorAll("select[data-draft]"),
      ].filter((box) => box.dataset.draft !== submitted),
      fields = refused ? typed.filter((box) => !box.dataset.draft) : [],
      folds = new Map(
        [...paper.querySelectorAll("details[data-touched]")].map((fold) => [
          fold.dataset.fold,
          fold.open,
        ]),
      );
    openTaskCard(state.current, work, versions, state.tasks);
    for (const fold of dialog.querySelectorAll("details[data-fold]"))
      if (folds.has(fold.dataset.fold)) {
        fold.open = folds.get(fold.dataset.fold);
        fold.dataset.touched = "";
      }
    for (const box of drafts) restore(box);
    dialog.scrollTop = scroll;
    if (focused) restore(focused, (drawn) => drawn)?.focus();
    for (const box of fields)
      restore(box, (drawn) =>
        withTyping(
          drawn,
          box.defaultValue,
          box.value,
          box.matches("input, [data-field=title] textarea") ? " " : "\n\n",
        ),
      )?.focus();
  };
  const reload = async (refused, submitted) =>
    show(await read(), refused, submitted);
  const follow = () => {
    const run = queue.then(async () => {
      const latest = await read();
      if (
        latest.current &&
        (latest.current.version !== state.current?.version ||
          others(latest.tasks) !== others(state.tasks) ||
          JSON.stringify(memosFor(work, task.number)) !== memos) &&
        !paper.querySelector(".dragging") &&
        !unsaved().length
      )
        show(latest);
    });
    queue = run.catch(() => {});
    return run;
  };
  const save = (patch, redraw = false, submitted) => {
    if (redraw) paper.inert = true;
    const operation = queue.then(async () => {
      if (invalid) throw Error(t("최신 카드에서 다시 수정해 주세요"));
      try {
        const result = await rpc("task_edit", {
          work_id: work,
          number: state.current.number,
          version: state.current.version,
          ...(typeof patch === "function" ? patch() : patch),
        });
        state.current = result.task;
        dialog.querySelector(".dialog-error")?.remove();
        const updated = paper.querySelector("[data-updated]");
        if (updated) updated.textContent = date(state.current.updated);
      } catch (e) {
        invalid = true;
        try {
          await reload(true);
        } catch (readError) {
          error(readError);
        }
        error(
          e.code === "CONFLICT"
            ? Error(
                t(
                  "그 사이 카드가 바뀌어 저장하지 못했습니다. 바뀐 내용과 쓰던 글을 함께 남겨 두었으니 확인하고 다시 저장해 주세요",
                ),
              )
            : e,
        );
        throw e;
      }
      await refreshAll().catch(error);
      if (redraw && dialog.open && paper.isConnected)
        await reload(false, submitted).catch(error);
    });
    const finished = operation.finally(() => {
      if (redraw) paper.inert = false;
    });
    queue = finished.catch(() => {});
    return finished;
  };
  const settle = async () => {
    if (
      document.activeElement instanceof HTMLElement &&
      paper.contains(document.activeElement)
    )
      document.activeElement.blur();
    await queue;
    if (invalid) throw Error(t("최신 카드에서 다시 수정해 주세요"));
  };
  const close = async () => {
    if (
      document.activeElement instanceof HTMLElement &&
      paper.contains(document.activeElement)
    )
      document.activeElement.blur();
    await queue;
    if (!invalid) dialog.close();
  };
  const navigate = async (run) => {
    await settle();
    dialog.close();
    await run();
  };
  return { refreshAll, save, settle, close, navigate, follow };
}
