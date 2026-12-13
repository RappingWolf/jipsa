import { agents } from "../../packages/agents/shared.js";

/** @typedef {{id:string,terminal_id?:string,agent:import('../../packages/agents/shared.js').Agent}} Session */
/**
 * @param {{
 *   view: {stop: HTMLButtonElement, forceStop: HTMLButtonElement, status: HTMLElement},
 *   current: () => Session | null,
 *   ask: (message: string) => Promise<boolean>,
 *   notify: (session:Session,message:string) => void,
 *   rpc: (action: 'input' | 'stop', data: {session: string, terminal_id?: string, text?: string}) => Promise<unknown>,
 *   t: (text: string) => string,
 *   refresh: () => Promise<void>,
 *   error: (error: unknown) => void
 * }} dependencies
 */
export function mountConversationStop({
  view,
  current,
  ask,
  notify,
  rpc,
  t,
  refresh,
  error,
}) {
  /** @param {Session} session */
  async function endConversation(session) {
    const { cli, exit } = agents[session.agent];
    const target = { session: session.id, terminal_id: session.terminal_id };
    if (
      !(await ask(
        t(
          cli
            ? "CLI가 응답을 마치고 일반 대화 입력을 기다리는 상태인가요? 현재 입력을 비우고 {exit}를 전송합니다. 작업 중이거나 승인 화면이라면 닫기를 누르세요."
            : "셸을 닫습니다. 실행 중인 명령이 있으면 먼저 끝내세요.",
        ).replace("{exit}", exit),
      ))
    )
      return;
    await rpc("input", { ...target, text: "\x15" + exit });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await rpc("input", { ...target, text: "\r" });
    const message = t(
      cli
        ? "{exit}를 보냈습니다. 대화가 끝나면 '종료됨'으로 바뀝니다. 응답하지 않을 때만 강제 종료를 쓰세요."
        : "{exit}를 보냈습니다. 셸이 닫히면 '종료됨'으로 바뀝니다.",
    ).replace("{exit}", exit);
    if (current()?.id === session.id) view.status.textContent = message;
    else notify(session, message);
    await refresh();
  }
  view.stop.onclick = () => {
    const session = current();
    if (session) return endConversation(session).catch(error);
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
      await rpc("stop", { session: session.id });
      await refresh();
    } catch (e) {
      error(e);
    }
  };
  return endConversation;
}
