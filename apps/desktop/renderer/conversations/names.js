import { exposeToScripts, listing } from "../common.js";
import { t } from "../i18n.js";
import { agents } from "../packages/agents/shared.js";
export function workTitle(id, fallback = t("업무 없는 대화")) {
  return listing.works?.find((w) => w.id === id)?.title ?? fallback;
}
export function conversationPlace(session, work = session.work_id) {
  return workTitle(work) + " › " + sessionTitle(session);
}
export function agentName(agent) {
  return !agents[agent].cli
    ? t("터미널")
    : agent[0].toUpperCase() + agent.slice(1);
}
export function agentOptions() {
  return Object.keys(agents)
    .filter((agent) => agents[agent].cli)
    .map((agent) => new Option(agentName(agent), agent));
}
export function sessionTitle(s, shellNumber = 0) {
  if (!agents[s.agent].cli && shellNumber)
    return s.title || t("터미널") + " " + shellNumber;
  return (
    s.title ||
    (!agents[s.agent].cli
      ? t("터미널") + " · "
      : s.agent.toUpperCase() + t(" 대화 · ")) + s.id.slice(-6)
  );
}
exposeToScripts({ sessionTitle });
