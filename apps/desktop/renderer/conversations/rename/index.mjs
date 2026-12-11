import { withTyping } from "../../tasks/typing.mjs";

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
    target = null;
  });
  /** @param {Event} event */
  const submit = async (event) => {
    event.preventDefault();
    if (!target) return;
    try {
      await request("rename_session", { ...target, title: view.title.value });
      view.dialog.close();
      await changed();
    } catch (e) {
      const now =
        /** @type {{code?: string}} */ (e).code === "CONFLICT" &&
        (await latest(target.session));
      if (!now || now.version === target.session_version) return error(e);
      target.session_version = now.version;
      if ((now.title || "") === shown) return submit(event);
      view.title.value = withTyping(
        now.title || "",
        shown,
        view.title.value,
        " ",
      );
      shown = now.title || "";
      error(
        Error(
          "그 사이 대화 이름이 바뀌어 저장하지 못했습니다. 바뀐 이름과 쓰던 이름을 함께 남겨 두었으니 확인하고 다시 저장해 주세요",
        ),
      );
    }
  };
  view.form.onsubmit = submit;
}
