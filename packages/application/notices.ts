import { randomUUID } from "node:crypto";
import {
  Data,
  fail,
  isOneLine,
  noticeKeepDays,
  noticeMaxCounts,
  noticeMaxLength,
} from "../contracts";
import { Memos } from "./memos";

export const jipsaNotices = {
  moved:
    "Claude가 이 대화를 백그라운드 세션으로 옮겼습니다. 그대로 쓰면 되고, 대화를 끝내면 같이 끝납니다.",
  closed:
    "Jipsa에서는 대화를 백그라운드로 보낼 수 없어 닫았습니다. 다시 열면 이어집니다.",
  strayed:
    "다른 Claude 대화가 열려서 화면을 닫았습니다. 대화를 다시 열어 주세요.",
};
export class Notices extends Memos {
  notify(session: string, text: unknown) {
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.length > noticeMaxLength ||
      !isOneLine(text.trim())
    )
      fail(`알림은 1~${noticeMaxLength}자 한 줄로 쓰세요`);
    return this.notice(this.session(session), text, null, "ai");
  }
  jipsaNotice(session: string, kind: keyof typeof jipsaNotices) {
    return this.notice(
      this.session(session),
      jipsaNotices[kind],
      null,
      "jipsa",
    );
  }
  protected notice(
    session: Data,
    text: string,
    took: number | null,
    source: "auto" | "ai" | "jipsa",
    created = Date.now() / 1000,
  ) {
    const notice = {
      id: randomUUID(),
      session_id: session.id,
      work_id: session.work_id ?? null,
      text: text.trim().split("\n")[0].slice(0, noticeMaxLength),
      took,
      source,
      created,
      read: 0,
    };
    this.repo.insert("notices", notice);
    return notice;
  }
  noticeList(data: Data) {
    if (!noticeKeepDays.includes(data.keep))
      fail(`알림 보관 기간은 ${noticeKeepDays.join("·")}일 중 하나입니다`);
    if (!noticeMaxCounts.includes(data.max))
      fail(`알림 최대 개수는 ${noticeMaxCounts.join("·")} 중 하나입니다`);
    const oldest = Date.now() / 1000 - data.keep * 86400,
      all = this.repo.rows("notices").sort((a, b) => b.created - a.created),
      kept = all.filter((n) => n.created >= oldest),
      extra = kept
        .filter((n) => n.read)
        .slice(Math.max(0, data.max - kept.filter((n) => !n.read).length));
    for (const old of all.filter((n) => !kept.includes(n) || extra.includes(n)))
      this.repo.delete("notices", { id: old.id });
    return { notices: kept.filter((n) => !extra.includes(n)) };
  }
  noticeAdd(data: Data) {
    const notices = [],
      now = Date.now() / 1000;
    for (const s of this.repo.rows("sessions")) {
      const alive = this.alive(s);
      if (alive === null) continue;
      const noted = this.repo.rows("notices", { session_id: s.id });
      for (const turn of this.activity?.turns(s) ?? []) {
        const from = Math.max(turn.start, alive),
          took = turn.answered - from,
          same = noted.find(
            (n) =>
              n.source === "auto" && Math.abs(n.created - n.took - from) < 1,
          );
        if (
          now - turn.answered > 60 ||
          !(took >= data.min_seconds) ||
          same?.created === turn.answered ||
          (data.ai === true &&
            noted.some((n) => n.source === "ai" && n.created >= from))
        )
          continue;
        if (same) this.repo.delete("notices", { id: same.id });
        notices.push(
          this.notice(s, turn.answer ?? "", took, "auto", turn.answered),
        );
      }
    }
    return { notices };
  }
  noticeRead(data: Data) {
    const unread = this.repo
      .rows("notices")
      .filter(
        (n) =>
          !n.read &&
          (data.all === true ||
            n.id === data.id ||
            n.session_id === data.session),
      );
    for (const n of unread)
      this.repo.update("notices", { id: n.id }, { read: 1 });
    return { read: unread.length };
  }
}
