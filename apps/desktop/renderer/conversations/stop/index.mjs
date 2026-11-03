import { agents } from "../../packages/agents/shared.js";

/**
 * @param {{
 *   view: {stop: HTMLButtonElement, forceStop: HTMLButtonElement, status: HTMLElement},
 *   current: () => {id: string, agent: import('../../packages/agents/shared.js').Agent} | null,
 *   ask: (message: string) => Promise<boolean>,
 *   end: (session: {id: string, agent: import('../../packages/agents/shared.js').Agent}) => Promise<boolean>,
 *   request: (action: 'input' | 'stop', data: {session: string, text?: string}) => Promise<unknown>,
 *   t: (text: string) => string,
 *   changed: () => Promise<void>,
 *   error: (error: unknown) => void
 * }} dependencies
 */
export function mountConversationStop({
  view,
  current,
  ask,
  end,
  request,
  t,
  changed,
  error,
}) {
  view.stop.onclick = async () => {
    const session = current();
    if (!session) return;
    try {
      if (!(await end(session))) return;
      view.status.textContent = t(
        agents[session.agent].cli
          ? "/exit를 보냈습니다. 대화가 끝나면 '종료됨'으로 바뀝니다. 응답하지 않을 때만 강제 종료를 쓰세요."
          : "exit를 보냈습니다. 셸이 닫히면 '종료됨'으로 바뀝니다.",
      );
      await changed();
    } catch (e) {
      error(e);
    }
  };
  view.forceStop.onclick = async () => {
    const session = current();
    if (
      !session ||
      !(await ask(
        t(
          "CLI 프로세스를 강제로 종료할까요? 진행 중인 처리나 저장이 중단될 수 있습니다.",
        ),
      ))
    )
      return;
    try {
      await request("stop", { session: session.id });
      await changed();
    } catch (e) {
      error(e);
    }
  };
}
