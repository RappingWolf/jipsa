import { button, element } from "../common.js";
import { activeDocumentWork, readWorkDocument } from "../documents/index.js";
import { latestDocuments } from "../documents/status.js";
import { openWorkTask } from "./decisions.js";
import { handoverText, openWorkBoard } from "./index.js";
import { statusChip } from "./card-parts.js";
import { openTaskCard } from "./card.js";
export function cardLinks(task, work, versions, state, navigate) {
  const knownDocs = () =>
    latestDocuments(versions).filter((doc) => doc.work_id === work);
  const docName = (id) =>
    knownDocs().find((doc) => doc.document_id === id)?.name || id;
  const openDoc = (id) =>
    navigate(async () => {
      if (activeDocumentWork() !== work) await openWorkBoard(work);
      await readWorkDocument(
        work,
        id,
        knownDocs().find((doc) => doc.document_id === id)?.version,
      );
    });
  const linkCard = (item, cls = "paper-child-row") => {
    const row = button(
      "",
      () => navigate(() => openTaskCard(item, work, versions, state.tasks)),
      cls,
    );
    row.dataset.childTask = item.number;
    const name = element("span", item.title, "paper-child-title");
    if (item.important) name.append(element("span", " ★", "task-important"));
    if (item.blocked) name.append(element("span", " 🚩", "task-flag"));
    row.append(
      element("span", "#" + item.number),
      name,
      statusChip(item),
      element("span", "›", "paper-chevron"),
    );
    return row;
  };
  const handover = task?.record.sent || task?.record.received;
  const handoverLink = () =>
    button(
      handoverText(task, task.record.sent ? "sent" : "received", null),
      () => navigate(() => openWorkTask(handover.work_id, handover.number)),
      "paper-handover origin-chip",
    );
  return { knownDocs, docName, openDoc, linkCard, handover, handoverLink };
}
