import {
  agents,
  permissions,
  widePermissions,
} from "../packages/agents/shared.js";

const key = (name) => "jipsa.permission." + name;
const known = (agent, value) =>
  value === "" || permissions[agent]?.includes(value) ? value : null;

export function permissionDefault(agent) {
  return known(agent, localStorage.getItem(key(agent))) ?? "";
}
export function permissionKept(session) {
  if (!session || !agents[session.agent]?.cli) return "";
  return known(session.agent, localStorage.getItem(key(session.id))) ?? "";
}
export function permissionFor(session) {
  if (!session || !agents[session.agent]?.cli) return "";
  return (
    known(session.agent, localStorage.getItem(key(session.id))) ??
    permissionDefault(session.agent)
  );
}
export function choosePermission(session, value) {
  if (!session || known(session.agent, value) === null) return;
  localStorage.setItem(key(session.agent), value);
  localStorage.setItem(key(session.id), value);
}
export const permissionWide = (value) => widePermissions.includes(value);
export function fillPermissions(select, agent, value, t) {
  select.replaceChildren(
    new Option(t("CLI 설정 그대로"), ""),
    ...(permissions[agent] ?? []).map((name) => new Option(name, name)),
  );
  select.value = known(agent, value) ?? "";
}
