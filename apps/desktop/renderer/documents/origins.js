import { $, error } from "../common.js";
import { t } from "../i18n.js";
import { documentSendModes } from "../packages/documents/shared.js";
import { originChip } from "../tags.js";
import { chooseWork } from "../works/index.js";
import { openDocument, refreshDocuments } from "./index.js";
export function documentOrigins(doc) {
  const open = (id) => () => openDocument(id).catch(error);
  return [
    ...(doc?.from
      ? [
          documentSendModes[doc.from.kind].keepsSource
            ? originChip(
                t("사본") + " ← " + doc.from.work + " · v" + doc.from.version,
                open(doc.from.document_id),
              )
            : originChip("← " + doc.from.work, () =>
                openSourceWork(doc.from.work_id).catch(error),
              ),
        ]
      : []),
    ...(doc?.sent ?? []).map((sent) =>
      originChip(t("사본 보냄") + " → " + sent.work, open(sent.document_id)),
    ),
  ];
}
async function openSourceWork(work) {
  $("document-back").click();
  chooseWork(work);
  await refreshDocuments();
}
