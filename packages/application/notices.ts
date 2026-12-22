import { randomUUID } from "node:crypto";
import {
  Data,
  fail,
  isOneLine,
  noticeKeepDays,
  noticeMaxCounts,
  noticeMaxLength,
  required,
} from "../contracts";
import { memoReminder } from "../memos/shared";
import { Memos } from "./memos";
import { openDueTasks } from "./task-board";

const reminderLateDays = 7;
const reminderBefore = (days: unknown) =>
  Number.isSafeInteger(days) && Number(days) >= -1 && Number(days) <= 30;
const jipsaNotices = {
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
  private reminderItems() {
    return [
      ...this.notes()
        .filter(memoReminder)
        .map((memo) => ({
          target: "memo:" + memo.id,
          work_id: memo.work_id,
          name: memo.name || memo.content.split("\n")[0],
          date: memo.remind_on!,
          changed: memo.updated_at,
        })),
      ...openDueTasks(this.repo).map((task) => ({
        target: `task:${task.work_id}:${task.number}`,
        work_id: task.work_id,
        name: `#${task.number} ${task.title}`,
        date: task.record.due,
        changed: task.updated,
      })),
    ];
  }
  reminderCheck(data: Data, now = new Date()) {
    if (!reminderBefore(data.before))
      fail("미리 알림 날수가 올바르지 않습니다");
    const saved = new Map(
        this.repo.rows("reminders").map((row) => [row.target, row]),
      ),
      notices = [];
    for (const {
      target,
      work_id,
      name,
      date,
      changed,
    } of this.reminderItems()) {
      const own = saved.get(target),
        before = own?.before ?? data.before,
        [year, month, day] = date.split("-").map(Number),
        at = (days: number) => new Date(year, month - 1, day - days, 9),
        moment = [0, before].find((days) => now >= at(days));
      if (before < 0 || moment === undefined) continue;
      const sent = date + (moment ? "/before" : "/day");
      if (
        own?.sent === sent ||
        now >= at(-reminderLateDays) ||
        Math.max(changed, own?.changed ?? 0) >= at(moment).getTime() / 1000
      )
        continue;
      const left = Math.round(
          (at(0).getTime() - new Date(now).setHours(9, 0, 0, 0)) / 864e5,
        ),
        notice = {
          id: randomUUID(),
          session_id: "",
          work_id,
          text: `${left > 0 ? "D-" + left : left ? "D+" + -left : "D-Day"} · ${name}`.slice(
            0,
            noticeMaxLength,
          ),
          took: null,
          source: "reminder",
          created: now.getTime() / 1000,
          read: 0,
          target,
        };
      this.repo.transaction(() => {
        this.saveReminder(target, { sent });
        this.repo.insert("notices", notice);
      });
      notices.push(notice);
    }
    return {
      notices,
      before: Object.fromEntries(
        [...saved].map(([target, row]) => [target, row.before]),
      ),
    };
  }
  reminderSet(data: Data) {
    if (data.before !== null && !reminderBefore(data.before))
      fail("미리 알림 날수가 올바르지 않습니다");
    this.saveReminder(required(data, "target"), {
      before: data.before,
      changed: Date.now() / 1000,
    });
    return {};
  }
  private saveReminder(target: string, patch: Data) {
    if (this.repo.rows("reminders", { target }).length)
      this.repo.update("reminders", { target }, patch);
    else
      this.repo.insert("reminders", {
        target,
        before: null,
        changed: 0,
        sent: null,
        ...patch,
      });
  }
}
