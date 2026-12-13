import { withTyping } from "../../tasks/typing.mjs";
import {
  conversationRenamedMeanwhile,
  saveConversationName,
} from "../../packages/conversations/shared.js";

/**
 * @param {{
 *   view: {open: HTMLButtonElement, cancel: HTMLButtonElement,
 *     dialog: HTMLDialogElement, form: HTMLFormElement, title: HTMLInputElement},
 *   current: () => import('../../../../../packages/conversations').ConversationName | null,
 *   latest: (session: string) => Promise<import('../../../../../packages/conversations').ConversationName | undefined>,
 *   request: (action: 'rename_session', data: import('../../../../../packages/conversations').RenameConversationRequest) => Promise<unknown>,
 *   changed: () => Promise<void>,
 *   error: (error: unknown) => void
 * }} dependencies
 */
export function mountConversationRename({
  view,
  current,
  latest,
  request,
  changed,
  error,
}) {
  /** @type {{session: string, session_version: number} | null} */
  let target = null,
    shown = "";
  view.open.onclick = () => {
    const session = current();
    if (!session) return;
    target = { session: session.id, session_version: session.version };
    shown = session.title || "";
    view.title.value = shown;
    view.dialog.showModal();
    view.title.focus();
  };
  view.cancel.onclick = () => view.dialog.close();
  view.dialog.addEventListener("close", () => {
    if (!view.dialog.open) target = null;
  });
  /** @param {Event} event */
  const submit = async (event) => {
    event.preventDefault();
    const editing = target;
    if (!editing || !view.dialog.open) return;
    try {
      const now = await saveConversationName(
        request,
        latest,
        { ...editing, title: view.title.value },
        shown,
      );
      if (!now) {
        if (target === editing) view.dialog.close();
        return await changed();
      }
      if (target !== editing || !view.dialog.open) return;
      editing.session_version = now.version;
      view.title.value = withTyping(
        now.title || "",
        shown,
        view.title.value,
        " ",
      );
      shown = now.title || "";
      error(Error(conversationRenamedMeanwhile));
    } catch (e) {
      if (!target || target === editing) error(e);
    }
  };
  view.form.onsubmit = submit;
}
