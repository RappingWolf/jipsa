import { cliName, Data, fail } from "../contracts";
import type { ActivitySummary } from "../activity/shared";
import { Works } from "./works";

export class Subagents extends Works {
  private shown = new Map<string, string>();
  protected shownAgents(session: string, summary: ActivitySummary | null) {
    const agents = JSON.stringify(
      (summary?.agents ?? [])
        .filter((agent) => agent.state === "working")
        .map(({ id, name, started, last }) => ({ id, name, started, last })),
    );
    if (this.shown.get(session) !== agents) {
      this.shown.set(session, agents);
      const updated_at = Date.now() / 1000;
      if (this.repo.rows("session_agents", { session_id: session }).length)
        this.repo.update(
          "session_agents",
          { session_id: session },
          { agents, updated_at },
        );
      else
        this.repo.insert("session_agents", {
          session_id: session,
          agents,
          updated_at,
        });
    }
    return summary;
  }
  agentEnds(session: string): Record<string, number> {
    const [row] = this.repo.rows("session_agents", { session_id: session });
    return row ? JSON.parse(row.ended) : {};
  }
  runningAgents(session: string): Data[] {
    const [row] = this.repo.rows("session_agents", { session_id: session });
    const ended = this.agentEnds(session);
    return row
      ? JSON.parse(row.agents).filter((agent: Data) => !(agent.id in ended))
      : [];
  }
  endAgent(session: string, name: string) {
    const found = this.runningAgents(session).filter(
      (agent) => agent.id === name || agent.name === name,
    );
    if (found.length !== 1)
      fail(
        found.length
          ? "이름이 같은 서브에이전트가 여럿입니다. ID로 적으세요: " +
              found.map((agent) => agent.id).join(", ")
          : `실행 중으로 보이는 서브에이전트에 ${name}이(가) 없습니다. ${cliName} agent list로 확인하세요`,
      );
    this.repo.update(
      "session_agents",
      { session_id: session },
      {
        ended: JSON.stringify({
          ...this.agentEnds(session),
          [found[0].id]: Date.now() / 1000,
        }),
      },
    );
    return { ended: found[0].id, name: found[0].name };
  }
}
