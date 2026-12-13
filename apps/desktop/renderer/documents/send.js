import { $, element, error, listing, rpc } from "../common.js";
import { t } from "../i18n.js";
import {
  documentDefaultSendMode,
  documentSendModes,
} from "../packages/documents/shared.js";
import { refreshDocuments, selectedDocument } from "./index.js";
export function sendDocumentDialog(work, doc) {
  const dialog = $("send-dialog"),
    form = $("send-form");
  $("send-name").textContent = doc.name;
  $("send-work").replaceChildren(
    ...(listing.works || [])
      .filter((item) => item.id !== work)
      .map((item) => {
        const option = element("option", item.title);
        option.value = item.id;
        return option;
      }),
  );
  $("send-modes").replaceChildren(
    ...Object.entries(documentSendModes).map(([mode, { label }]) => {
      const choice = element("label"),
        radio = element("input");
      radio.type = "radio";
      radio.name = "send-mode";
      radio.value = mode;
      radio.checked = mode === documentDefaultSendMode;
      choice.append(radio, t(label));
      return choice;
    }),
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    const mode = form.elements["send-mode"].value;
    dialog.close();
    rpc("document_send", {
      work_id: work,
      document_id: doc.document_id,
      to_work_id: $("send-work").value,
      mode,
    })
      .then(() => {
        if (
          !documentSendModes[mode].keepsSource &&
          selectedDocument?.document_id === doc.document_id
        )
          $("document-back").click();
        return refreshDocuments();
      })
      .catch(error);
  };
  $("send-cancel").onclick = () => dialog.close();
  dialog.showModal();
}
