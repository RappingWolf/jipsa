import { cardPrLine, prChip, pullOf } from "./pr-state.js";
import { button, dateBox, element, error, listing, rpc } from "../common.js";
import { t, uiLanguage } from "../i18n.js";
import {
  taskClosed,
  taskStatusNames,
  taskTypeNames,
} from "../packages/tasks/shared.js";
import { openLink } from "../links.js";
import { knownTags, tagEditor } from "../tags.js";
import { openWorkTask } from "./decisions.js";
import {
  taskLabel,
  taskShownStatus,
  taskStatusText,
  taskTypeName,
} from "./index.js";
import { linkedText, taskReplyControls } from "./reply.js";
import { reorder, statusChip, taskField } from "./card-parts.js";
import { openTaskCard } from "./card.js";
import { date } from "../time.js";
import { remindSelect } from "../remind.js";
import { workStatusRules } from "../packages/works/shared.js";
export function taskSidebar(card) {
  const {
    task,
    kind,
    work,
    versions,
    dialog,
    body,
    side,
    header,
    save,
    settle,
    navigate,
    editable,
    linkCard,
    handover,
    handoverLink,
    knownDocs,
    docName,
    openDoc,
  } = card;
  side.append(element("h2", t("세부 항목")));
  const selectControl = (
    field,
    value,
    choices,
    patch = (value) => ({ [field]: value }),
  ) => {
    const control = element("select", undefined, "paper-chip");
    control.dataset.field = field;
    for (const [key, name] of choices) control.add(new Option(name, key));
    control.value = String(value ?? "");
    control.onchange = () => save(patch(control.value), true).catch(() => {});
    return control;
  };
  const select = (label, field, value, choices, patch) => {
    const control = selectControl(field, value, choices, patch);
    side.append(taskField(label, control));
    return control;
  };
  const status = select(
    "상태",
    "status",
    task.status,
    Object.keys(taskStatusNames).map((key) => [
      key,
      taskStatusText(key === task.status ? taskShownStatus(task) : key),
    ]),
  );
  status.dataset.status = taskShownStatus(task);
  status.querySelector('[value="cancelled"]').dataset.opens = "cancel";
  status.onchange = () => {
    if (status.value !== "cancelled") {
      save({ status: status.value }, true).catch(() => {});
      return;
    }
    status.value = card.current.status;
    if (body.querySelector(".paper-cancel")) return;
    const cancel = taskReplyControls(
      card.current,
      work,
      dialog,
      settle,
      "cancel",
    );
    body.insertBefore(cancel, header.nextSibling);
    cancel.querySelector("textarea").focus();
  };
  if (kind === "task") {
    const storyTask = card.tasks.find(
      (item) => item.kind === "story" && item.number === task.story,
    );
    const storyField = element("div", undefined, "paper-field"),
      storyValue = element("span");
    storyValue.append(
      storyTask
        ? button(
            "#" + storyTask.number + " " + storyTask.title + " ›",
            () =>
              navigate(() =>
                openTaskCard(storyTask, work, versions, card.tasks),
              ),
            "paper-chip paper-story-chip",
          )
        : button(
            t("스토리 없음") + " ＋",
            () => {
              const control = selectControl(
                "story",
                "",
                [
                  ["", t("스토리 없음")],
                  ...card.tasks
                    .filter(
                      (item) => item.kind === "story" && !taskClosed(item),
                    )
                    .map((item) => [item.number, taskLabel(item)]),
                ],
                (value) => ({ story: value ? Number(value) : null }),
              );
              storyValue.replaceChildren(control);
              control.focus();
            },
            "paper-chip paper-story-chip",
          ),
    );
    storyField.append(element("span", t("스토리")), storyValue);
    side.append(storyField);
    select(
      "종류",
      "type",
      task.record.type,
      Object.keys(taskTypeNames).map((key) => [key, taskTypeName(key)]),
    );
    if (task.record.type === "qa")
      select(
        "확인할 범위",
        "target",
        task.record.target,
        [
          ["", t(task.story ? "스토리 전체" : "업무 전체")],
          ...card.tasks
            .filter((item) => item.number !== task.number)
            .map((item) => [item.number, taskLabel(item)]),
        ],
        (value) => ({ target: value ? Number(value) : null }),
      );
  } else side.append(taskField("종류", element("span", t("스토리"))));
  const tagField = element("div", undefined, "paper-field");
  tagField.append(
    element("span", t("태그")),
    tagEditor(task.record.tags, knownTags(card.tasks, versions), (tag, add) =>
      save(
        {
          tags: add
            ? [...task.record.tags, tag]
            : task.record.tags.filter((item) => item !== tag),
        },
        true,
        "tag",
      ).catch(() => {}),
    ),
  );
  tagField.querySelector("input").dataset.draft = "tag";
  side.append(tagField);
  const saveOnLeave = (box, field) => {
    box.dataset.field = field;
    box.defaultValue = task.record[field] || "";
    box.onblur = () => {
      if (box.value.trim() !== box.defaultValue)
        save({ [field]: box.value.trim() }, true).catch(() => {});
    };
    box.onkeydown = (event) => {
      if (
        event.key === "Enter" &&
        !event.isComposing &&
        box.type !== "textarea"
      )
        box.blur();
    };
  };
  const due = dateBox(task.record.due);
  due.className = "paper-chip";
  saveOnLeave(due, "due");
  side.append(taskField("마감일", due));
  if (task.record.due) {
    const remind = remindSelect(`task:${work}:${task.number}`);
    remind.className = "paper-chip";
    side.append(taskField("미리 알림", remind));
  }
  const ticket = element("input", undefined, "paper-chip");
  ticket.placeholder = "PROJ-1234";
  saveOnLeave(ticket, "ticket");
  side.append(taskField("연결 이슈", ticket));
  if (task.record.merged?.length)
    side.append(
      taskField(
        "배포 서비스의 머지 커밋",
        element(
          "span",
          task.record.merged.map((m) => m.service + "@" + m.commit).join("\n"),
          "paper-merged",
        ),
      ),
    );
  const deployNote = element("textarea", undefined, "dn-field");
  deployNote.rows = 2;
  deployNote.placeholder = t("배포에 들어가면 배포 창에 같이 보일 주의점");
  saveOnLeave(deployNote, "deploy_note");
  side.append(taskField("배포 노트", deployNote));
  const permission = element("div", undefined, "paper-permission"),
    check = element("input");
  check.type = "checkbox";
  check.checked = !task.important;
  const star = element("span", "★", "task-important");
  star.hidden = !task.important;
  check.onchange = () => {
    star.hidden = check.checked;
    save({ important: !check.checked }).catch(() => {});
  };
  const permissionField = taskField("AI 완료 허용", check);
  permissionField.insertBefore(star, check);
  permission.append(
    permissionField,
    element("p", t("체크하지 않으면 AI가 완료하기 전에 허가를 요청합니다")),
  );
  side.append(permission);
  const fold = (name, count, icon, open = count > 0) => {
    const node = element("details", undefined, "paper-side-fold");
    node.dataset.fold = name;
    node.open = open;
    const summary = element("summary");
    summary.append(
      element("span", "", "icon " + icon),
      element("span", t(name)),
      element("small", String(count)),
    );
    node.append(summary);
    side.append(node);
    return node;
  };
  const related = task.record.related || [];
  const relatedFold = fold(
    "관련 Task",
    related.length + (handover ? 1 : 0),
    "icon-link",
  );
  if (handover) {
    const link = handoverLink();
    relatedFold.append(link);
    rpc("task_list", { work_id: handover.work_id })
      .then(({ tasks }) => {
        const other = tasks.find((item) => item.number === handover.number);
        if (other && link.isConnected) {
          const kindLine = element("small", undefined, "paper-related-kind");
          kindLine.append(
            element("span", "", "icon icon-link"),
            t(task.record.sent ? "넘긴 곳" : "받은 곳") +
              " · " +
              t("자동 연결"),
          );
          link.replaceChildren(
            kindLine,
            element(
              "small",
              listing.works?.find((item) => item.id === handover.work_id)
                ?.title || "",
            ),
            element("span", "#" + other.number + " " + other.title),
            statusChip(other),
            element("span", "›", "paper-chevron"),
          );
          link.classList.replace("origin-chip", "paper-related-card");
        }
      })
      .catch(error);
  }
  for (const number of related) {
    const item = card.tasks.find((entry) => entry.number === number);
    const row = element("div", undefined, "paper-related");
    row.append(
      item
        ? linkCard(item, "paper-related-card")
        : button(
            "#" + number,
            () => navigate(() => openWorkTask(work, number)),
            "paper-text-button",
          ),
      button(
        "×",
        () =>
          save(
            {
              related: card.current.record.related.filter(
                (entry) => entry !== number,
              ),
            },
            true,
          ),
        "paper-remove",
      ),
    );
    relatedFold.append(row);
  }
  const relatedAdd = element("select");
  relatedAdd.add(new Option(t("＋ 관련 Task"), ""));
  for (const item of card.tasks.filter(
    (item) => item.number !== task.number && !related.includes(item.number),
  ))
    relatedAdd.add(new Option(taskLabel(item), item.number));
  relatedAdd.onchange = () => {
    if (relatedAdd.value)
      save(
        { related: [...card.current.record.related, Number(relatedAdd.value)] },
        true,
      ).catch(() => {});
  };
  relatedAdd.hidden = true;
  const linkedBox = element("div", undefined, "paper-linked");
  const drawLinked = () =>
    rpc("task_linked", { work_id: work, number: task.number })
      .then(({ linked }) => {
        linkedBox.replaceChildren(
          ...linked.map((item) => {
            const row = element("div", undefined, "paper-related"),
              open = button(
                "",
                () => navigate(() => openWorkTask(item.work_id, item.number)),
                "paper-related-card",
              );
            open.dataset.linkedTask = item.work_id + ":" + item.number;
            open.append(
              element("small", item.work),
              element("span", "#" + item.number + " " + item.title),
              statusChip({ ...item, record: {} }),
              element("span", "›", "paper-chevron"),
            );
            row.append(
              open,
              button(
                "×",
                () =>
                  rpc("task_link", {
                    work_id: work,
                    number: task.number,
                    other_work_id: item.work_id,
                    other_number: item.number,
                    add: false,
                  })
                    .then(drawLinked)
                    .catch(error),
                "paper-remove",
              ),
            );
            return row;
          }),
        );
        relatedFold.querySelector("summary small").textContent = String(
          related.length + (handover ? 1 : 0) + linked.length,
        );
        if (linked.length && relatedFold.dataset.touched === undefined)
          relatedFold.open = true;
      })
      .catch(error);
  drawLinked();
  const otherWork = element("select"),
    otherTask = element("select");
  otherWork.setAttribute("aria-label", t("다른 업무"));
  otherTask.setAttribute("aria-label", t("다른 업무의 카드"));
  otherWork.add(new Option(t("＋ 다른 업무의 카드"), ""));
  for (const item of listing.works?.filter(
    (entry) => entry.id !== work && workStatusRules[entry.status].pickable,
  ) ?? [])
    otherWork.add(new Option(item.title, item.id));
  otherWork.hidden = otherTask.hidden = true;
  otherWork.onchange = async () => {
    otherTask.replaceChildren(new Option(t("카드 고르기"), ""));
    otherTask.hidden = !otherWork.value;
    if (!otherWork.value) return;
    try {
      const { tasks } = await rpc("task_list", { work_id: otherWork.value });
      for (const item of tasks.filter((entry) => !taskClosed(entry)))
        otherTask.add(new Option(taskLabel(item), item.number));
    } catch (e) {
      error(e);
    }
  };
  otherTask.onchange = () => {
    if (!otherTask.value) return;
    rpc("task_link", {
      work_id: work,
      number: task.number,
      other_work_id: otherWork.value,
      other_number: Number(otherTask.value),
      add: true,
    })
      .then(drawLinked)
      .catch(error);
  };
  const relatedOpen = button(
    t("＋ 관련 Task"),
    () => {
      relatedOpen.hidden = true;
      relatedAdd.hidden = otherWork.hidden = false;
      relatedAdd.focus();
    },
    "paper-text-button",
  );
  relatedFold.append(linkedBox, relatedOpen, relatedAdd, otherWork, otherTask);
  const references = (refs, host, editableRefs) => {
    const list = element("div", undefined, "paper-references");
    refs.forEach((ref, index) => {
      const row = element("div", undefined, "paper-reference");
      const copy = element("div");
      const name = button(
        ref.kind === "doc" ? docName(ref.value) : ref.value,
        () =>
          ref.kind === "doc"
            ? openDoc(ref.value)
            : ref.value.startsWith("jipsa://")
              ? navigate(() => openLink(ref.value))
              : window.jipsa.open(ref.value),
        "paper-text-button",
      );
      const title = editableRefs
        ? editable(
            "refs",
            ref.title,
            (title) => ({
              refs: card.current.record.refs.map((entry, at) =>
                at === index ? { ...entry, title } : entry,
              ),
            }),
            "",
            "설명 추가",
          )
        : ref.title && element("span", ref.title);
      if (editableRefs) title.dataset.item = ref.value;
      if (ref.title) copy.append(title, " — ", name);
      else copy.append(name, ...(title ? [title] : []));
      row.append(copy);
      if (editableRefs)
        row.append(
          button(
            "×",
            () =>
              save(
                {
                  refs: card.current.record.refs.filter(
                    (_, at) => at !== index,
                  ),
                },
                true,
              ),
            "paper-remove",
          ),
        );
      list.append(row);
    });
    if (editableRefs)
      reorder(list, refs, (refs) => save({ refs }, true).catch(() => {}));
    host.append(list);
  };
  const refs = fold("참고자료", task.record.refs?.length || 0, "icon-note");
  references(task.record.refs || [], refs, true);
  const addReference = (kind) => {
    const form = element("form", undefined, "paper-reference-form");
    const value = kind === "doc" ? element("select") : element("input");
    if (kind === "doc")
      for (const doc of knownDocs().filter(
        (doc) =>
          !card.current.record.refs.some(
            (ref) => ref.kind === "doc" && ref.value === doc.document_id,
          ),
      ))
        value.add(new Option(doc.name, doc.document_id));
    else {
      value.type = "url";
      value.placeholder = t("링크");
    }
    value.required = true;
    value.setAttribute("aria-label", t(kind === "doc" ? "문서" : "링크"));
    const description = element("input");
    description.placeholder = t("설명");
    description.setAttribute("aria-label", t("설명"));
    value.dataset.draft = description.dataset.draft = "ref-" + kind;
    value.dataset.item = "value";
    description.dataset.item = "title";
    const submit = element("button", t("추가"));
    submit.type = "submit";
    if (kind === "doc" && !value.options.length)
      form.append(element("span", t("더 붙일 문서가 없습니다"), "muted"));
    else form.append(value, description, submit);
    form.onsubmit = async (event) => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await save(
          {
            refs: [
              ...card.current.record.refs,
              { kind, value: value.value, title: description.value },
            ],
          },
          true,
          "ref-" + kind,
        );
      } catch {
        submit.disabled = false;
      }
    };
    refs.querySelector("form")?.remove();
    refs.append(form);
    value.focus();
  };
  for (const [kind, label] of [
    ["doc", "＋ 문서"],
    ["link", "＋ 링크"],
  ]) {
    const open = button(
      t(label),
      () => addReference(kind),
      "paper-text-button",
    );
    open.dataset.opens = "ref-" + kind;
    refs.append(open);
  }
  const prs = fold("PR", task.record.prs.length, "icon-branch");
  prs.querySelector("summary small").before(...prChip(work, task.number, true));
  for (const url of task.record.prs) {
    const pull = pullOf(url),
      mark = cardPrLine(work, task, url);
    if (!pull) {
      const line = linkedText("p", url);
      line.append(" ", mark);
      prs.append(line);
      continue;
    }
    const row = element("div", undefined, "paper-pr"),
      link = element("a", "PR #" + pull.number + " ↗");
    link.href = url;
    link.onclick = (event) => {
      event.preventDefault();
      window.jipsa.open(url).catch(error);
    };
    row.append(link, mark, element("small", pull.host + " · " + pull.repo));
    prs.append(row);
  }
  const editPrs = element("details");
  editPrs.dataset.fold = "PR 수정";
  editPrs.append(
    element("summary", t("PR 수정")),
    editable("prs", task.record.prs.join("\n"), (value) => ({
      prs: value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    })),
  );
  prs.append(editPrs);
  const story = card.tasks.find((item) => item.number === task.story);
  if (story)
    references(
      story.record.refs || [],
      fold(
        uiLanguage === "en"
          ? "Story #" + story.number + " references"
          : "스토리 #" + story.number + "의 참고자료",
        story.record.refs?.length || 0,
        "icon-book",
        false,
      ),
      false,
    );
  const children =
    kind === "story"
      ? card.tasks.filter(
          (item) =>
            item.story === task.number &&
            (item.record.refs?.length ||
              item.record.prs?.length ||
              item.record.ticket ||
              item.record.merged?.length),
        )
      : [];
  if (children.length) {
    const below = fold("하위 Task 자료", children.length, "icon-book", false);
    for (const child of children) {
      const from = button(
        "#" + child.number + " " + child.title,
        () => navigate(() => openTaskCard(child, work, versions, card.tasks)),
        "paper-child-source",
      );
      from.title = t("카드 열기");
      below.append(from);
      if (child.record.refs?.length)
        references(child.record.refs, below, false);
      for (const url of child.record.prs || [])
        below.append(linkedText("p", url));
      const facts = [
        child.record.ticket,
        ...(child.record.merged || []).map((m) => m.service + "@" + m.commit),
      ].filter(Boolean);
      if (facts.length)
        below.append(element("p", facts.join(" · "), "paper-child-facts"));
    }
  }
  const timestamps = element("dl", undefined, "paper-timestamps");
  timestamps.append(
    element("dt", t("만든 때")),
    element("dd", date(task.created)),
    element("dt", t("마지막 수정")),
    element("dd", date(task.updated)),
  );
  timestamps.lastElementChild.dataset.updated = "";
  side.append(timestamps);
}
