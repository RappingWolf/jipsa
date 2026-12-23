require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-usecases-"));
process.env.JIPSA_DATA_DIR = dir;
process.env.JIPSA_APPS = path.join(dir, "apps");
process.env.JIPSA_RELEASE = path.join(dir, "release");
fs.mkdirSync(process.env.JIPSA_RELEASE);
fs.writeFileSync(path.join(process.env.JIPSA_RELEASE, "Jipsa-build.txt"), "\n");
const timer = setTimeout(() => {
  console.error("Use case check timeout", dir);
  app.exit(1);
}, 170000);

async function person(win) {
  const cdp = win.webContents.debugger;
  cdp.attach("1.3");
  const send = (method, params) => cdp.sendCommand(method, params);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const js = (code) => win.webContents.executeJavaScript(code);
  const wait = async (code, what) => {
    for (let i = 0; i < 600; i++) {
      if (
        await js(
          `(async () => { try { return !!(await (${code})); } catch { return false; } })()`,
        )
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw Error("Timed out: " + what);
  };
  const point = async (target, scroll = true) => {
    const at = await js(`(() => {
      const e = ${target};
      if (!e) return null;
      if (${scroll}) e.scrollIntoView({ block: "center", inline: "nearest" });
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const spots = [0.5, 0.1, 0.9, 0.3, 0.7].flatMap((fx) =>
        [0.5, 0.2, 0.8].map((fy) => ({ x: r.x + r.width * fx, y: r.y + r.height * fy })),
      );
      return spots.find((s) => e.contains(document.elementFromPoint(s.x, s.y))) || spots[0];
    })()`);
    if (!at) throw Error("Not on screen: " + target);
    return at;
  };
  let mouse = { x: 1, y: 1 },
    held = false;
  const mouseEvent = (type) =>
    send("Input.dispatchMouseEvent", {
      type,
      ...mouse,
      button: type === "mouseMoved" && !held ? "none" : "left",
      buttons: held ? 1 : 0,
      clickCount: type === "mouseMoved" ? 0 : 1,
    });
  const moveTo = async (to, steps = 4) => {
    const from = mouse;
    for (let i = 1; i <= steps; i++) {
      mouse = {
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
      };
      await mouseEvent("mouseMoved");
    }
  };
  const press = async () => {
    held = true;
    await mouseEvent("mousePressed");
  };
  const release = async () => {
    held = false;
    await mouseEvent("mouseReleased");
  };
  const codes = { Enter: [13, "\r"], Tab: [9], Escape: [27], Backspace: [8] };
  const key = async (name, extra = {}) => {
    const [code, text] = codes[name] || [name.toUpperCase().charCodeAt(0)];
    const event = {
      key: name,
      code: codes[name] ? name : "Key" + name.toUpperCase(),
      windowsVirtualKeyCode: code,
      ...extra,
    };
    await send("Input.dispatchKeyEvent", {
      type: text ? "keyDown" : "rawKeyDown",
      text,
      ...event,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      ...event,
      commands: undefined,
    });
  };
  return {
    js,
    wait,
    hover: async (target) => moveTo(await point(target)),
    click: async (target) => {
      await moveTo(await point(target));
      await press();
      await release();
    },
    drag: async (from, to) => {
      await moveTo(await point(from));
      await press();
      await moveTo(await point(to, false), 12);
      await release();
    },
    grab: async (target) => {
      await moveTo(await point(target));
      await press();
    },
    carry: (x, y) => moveTo({ x: mouse.x + x, y: mouse.y + y }, 12),
    release,
    key,
    digits: async (text) => {
      for (const digit of text) {
        const event = {
          key: digit,
          code: "Digit" + digit,
          windowsVirtualKeyCode: digit.charCodeAt(0),
        };
        await send("Input.dispatchKeyEvent", {
          type: "keyDown",
          text: digit,
          ...event,
        });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
      }
    },
    selectAll: () => key("a", { modifiers: 4, commands: ["selectAll"] }),
    type: (text) => send("Input.insertText", { text }),
    choose: (select, value) =>
      js(
        `(() => { const s = ${select}; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
      ),
  };
}

(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkTasks,
    updateFailure,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo),
    tasks = new WorkTasks(repo);
  const create = async (title) =>
    (
      await workspace.dispatch("create_work", {
        title,
        brief: "사용 사례 점검",
        references: [],
      })
    ).work;
  const work = await create("사용 사례 업무"),
    other = await create("결재 기다리는 업무");
  for (const title of ["아침 대화", "저녁 대화"])
    await workspace.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
      title,
    });
  const story = tasks.add(work.id, {
      title: "메모 붙일 스토리",
      criteria: "스토리 조건",
      kind: "story",
    }).number,
    card = tasks.add(work.id, {
      title: "번호로 찾을 카드",
      criteria: "카드 조건",
      story,
    }).number,
    finish = tasks.add(work.id, {
      title: "끌어서 끝낼 카드",
      criteria: "끝낼 조건",
      story,
    }).number;
  tasks.flag(
    other.id,
    tasks.add(other.id, { title: "답이 필요한 카드", criteria: "답이 있다" })
      .number,
    "어디까지 할까요?",
  );
  for (const note of [
    { content: "먼저 쓴 메모" },
    { content: "스토리에 붙은 메모", work_id: work.id, task: story },
  ])
    await workspace.dispatch("memo_save", note);
  const note = async (content) =>
    (await workspace.dispatch("memo_list", {})).notes.find(
      (item) => item.content === content,
    );
  const fakeAi = path.join(dir, "fake-ai"),
    typed = path.join(dir, "fake-ai-input");
  fs.writeFileSync(
    fakeAi,
    `#!${path.resolve("node_modules/node/bin/node")}
const fs = require("node:fs");
process.stdout.write("\\x1b[?2004h가짜 AI 준비\\r\\n› ");
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on("data", (data) => fs.appendFileSync(${JSON.stringify(typed)}, data));
`,
    { mode: 0o700 },
  );
  require("../dist/packages/agents").executable = (agent) =>
    agent === "shell" ? "/bin/sh" : fakeAi;
  const reached = async (text, what) => {
    for (let i = 0; i < 600; i++) {
      if (fs.existsSync(typed) && fs.readFileSync(typed, "utf8").includes(text))
        return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw Error("Timed out: " + what);
  };
  const recorded = (
    await workspace.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
      title: "기록 있는 대화",
    })
  ).session;
  const provider = "44444444-4444-4444-8444-444444444444";
  repo.update(
    "sessions",
    { id: recorded.id },
    { provider_session_id: provider, launched_at: Date.now() / 1000 },
  );
  const { ActivityRecords } = require("../dist/packages/activity");
  const seed = new ActivityRecords(
    path.join(dir, "activity"),
    path.join(dir, "activity-settings.json"),
  );
  for (const event of [
    { hook_event_name: "UserPromptSubmit", prompt: "a.ts 읽어 줘" },
    {
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Read",
      tool_input: { file_path: "/a.ts" },
    },
    {
      hook_event_name: "PostToolUse",
      tool_use_id: "t1",
      tool_response: { file: { content: "const a = 1" } },
    },
    { hook_event_name: "Stop", last_assistant_message: "읽었습니다" },
  ])
    seed.claude({ session_id: provider, ...event });
  seed.flush();
  const passed = [];

  app.once("browser-window-created", (_, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const {
          js,
          wait,
          hover,
          click,
          drag,
          grab,
          carry,
          release,
          key,
          digits,
          selectAll,
          type,
          choose,
        } = await person(win);
        await wait(
          "typeof build !== 'undefined' && build && document.querySelector('.work-row')",
          "app start",
        );
        await js(
          `void (window.pick = (selector, labels) => [...document.querySelectorAll(selector)].find((e) => labels.includes(e.textContent.trim())))`,
        );
        const plain = (field) =>
          js(
            `(() => { const s = getComputedStyle(${field}); return s.borderRadius === "0px" && s.boxShadow === "none" && s.marginTop === "0px" && s.backgroundColor === "rgba(0, 0, 0, 0)"; })()`,
          );
        const check = (ok, what) => {
          if (!ok) throw Error(what);
        };
        const cardOf = (number) =>
          `document.querySelector('.task-card[data-task="${number}"]')`;
        const paperOf = (id) =>
          `document.querySelector('.memo-note[data-note="${id}"]')`;
        const first = (await note("먼저 쓴 메모")).id;

        await click(
          `document.querySelector('.work-row button.item[title="사용 사례 업무"]')`,
        );
        await wait(
          `$('task-board-title').textContent === "사용 사례 업무" && document.querySelector('.task-card')`,
          "the Work board opens",
        );
        await click(`document.querySelector('#task-view [data-view="board"]')`);

        await click(`$('task-find')`);
        await wait(
          `$('card-find').open && document.activeElement === $('card-find').querySelector('input')`,
          "the find box on the board opens the card find with the cursor in it",
        );
        await type("#" + card);
        await wait(
          `$('card-find').querySelector('.card-find-row[aria-selected="true"] .card-find-title')?.textContent.startsWith("#${card}")`,
          "typing a card number lists that card first",
        );
        await key("Enter");
        await wait(
          `!$('card-find').open && $('task-dialog').open && $('task-dialog-title').textContent.startsWith("#${card} ")`,
          "Enter opens that card",
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "Escape closes the card");
        await key("f", { modifiers: 4 });
        await wait(
          `$('card-find').open && $('card-find').querySelector('input').value === ""`,
          "the find shortcut on the board opens the card find, empty",
        );
        await type("999");
        await wait(
          `$('card-find').querySelector('.card-find-none') && !$('card-find').querySelector('.card-find-row')`,
          "an unknown number says so",
        );
        await key("Enter");
        await key("Escape");
        await wait(`!$('card-find').open`, "Escape closes the card find");
        check(
          !(await js(`$('task-dialog').open`)),
          "an unknown number opens no card",
        );
        await key("f", { modifiers: 4 });
        await wait(`$('card-find').open`, "the card find opens again");
        await type("#" + card);
        await wait(
          `$('card-find').querySelector('.card-find-row .card-find-title')?.textContent.startsWith("#${card}")`,
          "the list shows the first number",
        );
        await selectAll();
        await type("#" + finish);
        await key("Enter");
        await wait(
          `!$('card-find').open && $('task-dialog').open && $('task-dialog-title').textContent.startsWith("#${finish} ")`,
          "Enter right after retyping opens the card of the number now in the box",
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "Escape closes the card");
        await key("f", { modifiers: 4 });
        await wait(
          `$('card-find').open && $('card-find').querySelector('input').value === ""`,
          "the card find opens empty",
        );
        await type("#" + card);
        await key("Enter");
        await wait(
          `!$('card-find').open && $('task-dialog').open && $('task-dialog-title').textContent.startsWith("#${card} ")`,
          "Enter right after typing waits for the list and opens that card",
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "Escape closes the card");
        passed.push("open a card by its number");

        await js(
          `document.querySelector('.work-row button.item[title="사용 사례 업무"]').focus()`,
        );
        await key("Enter");
        await wait(
          `document.activeElement === $('task-board-title')`,
          "Enter on a Work row puts the focus on its board",
        );
        const why = `$('task-dialog').querySelector('[data-field="why"] .paper-prose')`;
        await js(`${cardOf(finish)}.focus()`);
        await key("Enter");
        await wait(`$('task-dialog').open && ${why}`, "Enter opens the card");
        await js(`${why}.focus()`);
        await key("Enter");
        await type("되돌릴 글");
        await key("Escape");
        await wait(
          `$('task-dialog').open && document.activeElement === ${why} && !${why}.textContent.includes("되돌릴 글")`,
          "Escape in a card box takes back the typing and keeps the focus on that field",
        );
        await key("Enter");
        await type("키보드로 쓴 배경");
        await key("Tab");
        await key("Escape");
        await wait(
          `!$('task-dialog').open && document.activeElement === ${cardOf(finish)} && ${cardOf(finish)}.matches(':focus-visible')`,
          "after the save redrew the board, Escape puts the focus back on the same board card",
        );
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${finish}).record.why === "키보드로 쓴 배경")`,
          "Tab out of the box saved it",
        );
        await key("Enter");
        await wait(`$('task-dialog').open`, "Enter opens the card again");
        await key("f", { modifiers: 4 | 8 });
        await wait(
          `!$('task-dialog').open && $('card-find').open && document.activeElement === $('card-find').querySelector('input')`,
          "⇧⌘F with a card open closes the card and opens the card find",
        );
        await key("Escape");
        await wait(`!$('card-find').open`, "Escape closes the card find");
        passed.push("work a card with the keyboard only");

        await drag(
          cardOf(finish),
          `document.querySelector('.task-lane[data-story="${story}"] .task-column[data-status="done"]')`,
        );
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${finish}).status === "done")`,
          "dragging a card to the done column closes it",
        );
        await wait(
          `${cardOf(finish)}?.querySelector('.task-done')`,
          "the closed card says who closed it",
        );
        passed.push("drag a card to done");

        await click(cardOf(finish));
        await wait(
          `$('task-dialog').open && $('task-dialog').querySelector('[data-field="did"] .paper-prose')`,
          "a closed card shows what was done",
        );
        await click(
          `$('task-dialog').querySelector('[data-field="did"] .paper-prose')`,
        );
        await wait(
          `$('task-dialog').querySelector('[data-field="did"] textarea')`,
          "clicking what was done lets me write it",
        );
        await type("서비스 A 머지");
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${finish}).record.did === "서비스 A 머지")`,
          "leaving the field saves what was done",
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "Escape closes the card");
        passed.push("write what was done on a closed card");

        const field = (name) =>
            `$('task-dialog').querySelector('[data-field="${name}"]')`,
          stored = (number) =>
            js(
              `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${number}))`,
            );
        await click(cardOf(card));
        await wait(
          `$('task-dialog').open && ${field("due")}`,
          "an open card has a due date box",
        );
        await js(`${field("due")}.focus()`);
        await digits("12062026");
        check(
          !(await stored(card)).record.due &&
            (await js(`document.activeElement === ${field("due")}`)),
          "a date still being typed is not saved and keeps the cursor",
        );
        await key("Enter");
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${card}).record.due).then((due) => due && !due.startsWith("000") && due === ${field("due")}?.value)`,
          "Enter saves the whole date that was typed",
        );
        passed.push("type a card's due date on the keyboard");

        const sideFold = (at) =>
            `$('task-dialog').querySelectorAll('.paper-side-fold')[${at}]`,
          foldsOpen = `${sideFold(1)}.open && ${sideFold(2)}.open && ${sideFold(2)}.querySelector('details').open`,
          askBox = `$('task-dialog').querySelector('[data-reply-text]')`,
          askTarget = `$('task-dialog').querySelector('.task-reply select')`,
          checkAdd = `$('task-dialog').querySelector('.paper-check-add input')`,
          tagBox = `$('task-dialog').querySelector('.tag-editor input')`,
          linkForm = (at) =>
            `$('task-dialog').querySelectorAll('.paper-reference-form input')[${at}]`;
        await wait(
          `!$('task-dialog').querySelector('.task-paper').inert`,
          "the card is drawn again after the save",
        );
        const due = (await stored(card)).record.due,
          dueKept = async (what) => {
            await new Promise((resolve) => setTimeout(resolve, 300));
            check(
              (await stored(card)).record.due === due &&
                (await js(`${field("due")}.value`)) === due,
              what,
            );
          };
        await js(`${field("due")}.focus()`);
        await key("Backspace");
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await dueKept(
          "a due date left with its month deleted is not saved and the saved date comes back",
        );
        await js(`${field("due")}.focus()`);
        await digits("121526");
        await key("Enter");
        await dueKept("a due date typed with a two-digit year is not saved");
        await js(`${field("due")}.focus()`);
        await digits("02312027");
        await key("Enter");
        await dueKept("a due date that does not exist is not saved");
        await js(`${field("due")}.focus()`);
        await digits("1");
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await dueKept(
          "a due date left with one digit typed into its month is not saved",
        );
        await js(`${field("due")}.focus()`);
        for (const part of [0, 1, 2]) {
          await key("Backspace");
          if (part < 2) await key("Tab");
        }
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${card}).record.due === "") && !$('task-dialog').querySelector('.task-paper').inert`,
          "emptying the whole due date box clears the saved date",
        );
        passed.push("keep the saved due date when a typed one is unfinished");

        for (const summary of [
          `${sideFold(1)}.querySelector('summary')`,
          `${sideFold(2)}.querySelector('summary')`,
          `${sideFold(2)}.querySelector(':scope details summary')`,
        ])
          await click(summary);
        await wait(foldsOpen, "folds on the side of a card open when pressed");
        tasks.note(work.id, card, { did: "AI가 그 사이 한 일" });
        await wait(
          `${field("did")}.textContent.includes("AI가 그 사이 한 일")`,
          "an open card shows by itself what the AI wrote on it",
        );
        check(
          await js(foldsOpen),
          "the folds I opened stay open when the card shows the AI's change",
        );
        await click(`$('task-dialog').querySelector('.paper-ask')`);
        await wait(askBox, "asking the AI opens a box to write in");
        await type("쓰던 질문");
        const chosen = await js(`[...${askTarget}.options].at(-1).value`);
        check(
          chosen !== (await js(`${askTarget}.value`)),
          "the ask box offers more than one conversation",
        );
        await choose(askTarget, chosen);
        await click(checkAdd);
        await type("체크 하나");
        await key("Enter");
        await wait(
          `$('task-dialog').querySelector('.paper-check-row') && ${checkAdd}.value === "" && document.activeElement === ${checkAdd}`,
          "Enter adds the checklist item and leaves the add box empty with the cursor in it",
        );
        await type("쓰던 체크 항목");
        await click(
          `$('task-dialog').querySelector('.paper-check-row input[type=checkbox]')`,
        );
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${card}).record.subtasks[0].done)`,
          "ticking a checklist item saves it",
        );
        check(
          await js(`${checkAdd}.value === "쓰던 체크 항목"`),
          "ticking a checklist item keeps what I was typing in the add box",
        );
        await click(tagBox);
        await type("새태그");
        await key("Enter");
        await wait(
          `$('task-dialog').querySelector('.tag-editor .tag-chip')?.textContent.includes("새태그") && !$('task-dialog').querySelector('.task-paper').inert`,
          "Enter in the tag box adds the tag",
        );
        check(
          await js(
            `${askBox}?.value === "쓰던 질문" && ${askTarget}?.value === ${JSON.stringify(chosen)} && ${checkAdd}.value === "쓰던 체크 항목" && ${foldsOpen}`,
          ),
          "a save that redraws the card keeps the question I was writing with the conversation I chose for it, the checklist item I was writing and the folds I opened",
        );
        await click(
          `pick('#task-dialog .paper-side-fold button', ['＋ 링크', '+ Link'])`,
        );
        await wait(linkForm(0), "the link button opens a form");
        await type("https://example.com/a");
        await click(linkForm(1));
        await type("쓰던 설명");
        await click(tagBox);
        await type("쓰던태그");
        await click(`${field("why")}.querySelector('.paper-prose')`);
        await wait(
          `${field("why")}.querySelector('textarea')`,
          "clicking the background lets me write it",
        );
        await type("AI가 고치는 동안 쓴 배경");
        tasks.note(work.id, card, { append: ["AI가 덧붙인 비고"] });
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `$('task-dialog').querySelector('.dialog-error') && ${field("why")}.querySelector('textarea')?.value === "AI가 고치는 동안 쓴 배경" && ${field("note")}.textContent.includes("AI가 덧붙인 비고")`,
          "a save refused because the AI changed the card shows the AI's change and keeps what I typed in its box",
        );
        check(
          await js(
            `$('task-dialog').querySelector('.dialog-error').textContent === t("그 사이 카드가 바뀌어 저장하지 못했습니다. 바뀐 내용과 쓰던 글을 함께 남겨 두었으니 확인하고 다시 저장해 주세요")`,
          ),
          "a save refused because the card changed tells me the change and my text were both kept and to save again",
        );
        check(
          await js(
            `document.activeElement === ${field("why")}.querySelector('textarea') && ${askBox}?.value === "쓰던 질문" && ${askTarget}?.value === ${JSON.stringify(chosen)} && ${checkAdd}.value === "쓰던 체크 항목" && ${linkForm(0)}?.value === "https://example.com/a" && ${linkForm(1)}?.value === "쓰던 설명" && ${tagBox}.value === "쓰던태그" && ${foldsOpen}`,
          ),
          "a refused save also keeps what I was writing in the ask box with its conversation, the checklist add box, the link form and the tag box, and the folds I opened",
        );
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${card}).record.why === "AI가 고치는 동안 쓴 배경") && !$('task-dialog').querySelector('.dialog-error')`,
          "leaving the box again saves it and clears the error line",
        );
        await click(`${field("note")}.querySelector('.paper-prose')`);
        await wait(
          `document.activeElement === ${field("note")}.querySelector('textarea')`,
          "clicking the remarks lets me write them",
        );
        await type("\n사람이 덧붙인 비고");
        tasks.note(work.id, card, { append: ["AI가 같은 칸에 덧붙인 비고"] });
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `$('task-dialog').querySelector('.dialog-error') && rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => ${field("note")}.querySelector('textarea')?.value === r.tasks.find((t) => t.number === ${card}).record.note + "\\n\\n사람이 덧붙인 비고")`,
          "a save refused because the AI wrote in the same box shows the AI's text with what I added under it",
        );
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => /AI가 같은 칸에 덧붙인 비고[\\s\\S]*사람이 덧붙인 비고$/.test(r.tasks.find((t) => t.number === ${card}).record.note)) && !$('task-dialog').querySelector('.dialog-error')`,
          "leaving the box again keeps both the AI's text and mine",
        );
        const settled = `!$('task-dialog').querySelector('.task-paper').inert`,
          tagged = (tag) =>
            `[...$('task-dialog').querySelectorAll('.tag-editor .tag-chip')].some((chip) => chip.firstChild.textContent === "#${tag}")`;
        tasks.note(work.id, card, { append: ["AI가 또 덧붙인 비고"] });
        await click(tagBox);
        await key("Enter");
        await wait(
          `$('task-dialog').querySelector('.dialog-error') && ${settled} && ${field("note")}.textContent.includes("AI가 또 덧붙인 비고")`,
          "a tag whose save is refused because the AI changed the card shows the AI's change",
        );
        check(
          await js(`${tagBox}.value === "쓰던태그" && !${tagged("쓰던태그")}`),
          "a refused tag stays in the tag box",
        );
        await click(tagBox);
        await key("Enter");
        await wait(
          `${tagged("쓰던태그")} && ${settled}`,
          "Enter again adds the tag that was kept",
        );
        check(
          await js(
            `${tagBox}.value === "" && ${linkForm(0)}?.value === "https://example.com/a" && ${linkForm(1)}?.value === "쓰던 설명" && ${checkAdd}.value === "쓰던 체크 항목"`,
          ),
          "a tag that was added leaves the tag box empty and keeps the other things I was writing",
        );
        await click(tagBox);
        await type("가".repeat(40));
        await key("Enter");
        await wait(
          `$('task-dialog').querySelector('.dialog-error') && ${settled}`,
          "a tag that is too long is refused",
        );
        check(
          await js(`${tagBox}.value === ${JSON.stringify("가".repeat(40))}`),
          "a tag refused for its length stays in the tag box",
        );
        await click(tagBox);
        await key("Escape");
        check(
          await js(`$('task-dialog').open && ${tagBox}.value === ""`),
          "Escape takes the refused tag back and keeps the card open",
        );
        await click(linkForm(1));
        await key("Enter");
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.find((t) => t.number === ${card}).record.refs.length === 1) && ${settled}`,
          "Enter in the link form adds the link",
        );
        check(
          await js(
            `!$('task-dialog').querySelector('.paper-reference-form') && ${checkAdd}.value === "쓰던 체크 항목"`,
          ),
          "a link that was added closes its form, so a second Enter cannot add it again, and the other things I was writing stay",
        );
        await click(checkAdd);
        await key("Escape");
        check(
          await js(`$('task-dialog').open && ${checkAdd}.value === ""`),
          "Escape takes back the checklist item I was writing and keeps the card open",
        );
        await type("x".repeat(120));
        await key("Enter");
        await wait(
          `$('task-dialog').querySelectorAll('.paper-check-row').length === 2 && ${checkAdd}.value === ""`,
          "a long checklist item is added",
        );
        check(
          await js(
            `$('task-dialog').scrollWidth <= $('task-dialog').clientWidth && $('task-dialog').querySelectorAll('.paper-check-row')[1].getBoundingClientRect().right <= $('task-dialog').querySelector('.paper-body').getBoundingClientRect().right`,
          ),
          "a checklist item of 120 letters without a space wraps inside the card",
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "Escape closes the card");
        passed.push("keep what I typed while the AI changes the card");

        const stays = async (what) => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          check(await js(`$('task-dialog').open`), what);
        };
        await click(cardOf(card));
        await wait(
          `$('task-dialog').open && ${field("title")}`,
          "the card opens again",
        );
        const titled = (await stored(card)).title;
        await click(`${field("title")}.querySelector('.paper-prose')`);
        await wait(
          `${field("title")}.querySelector('textarea')`,
          "clicking the title lets me write it",
        );
        await type(" 첫 줄\n둘째 줄");
        check(
          await js(
            `${field("title")}.querySelector('textarea').value === ${JSON.stringify(titled + " 첫 줄 둘째 줄")}`,
          ),
          "a line break that comes with inserted text becomes a space in the title",
        );
        await key("Escape");
        await stays("Escape in the title editor keeps the card open");
        check(
          (await js(
            `!${field("title")}.querySelector('textarea') && ${field("title")}.querySelector('.paper-prose').textContent === ${JSON.stringify(titled)}`,
          )) && (await stored(card)).title === titled,
          "Escape in the title editor gives up that edit only",
        );
        await click(`${field("title")}.querySelector('.paper-prose')`);
        await wait(
          `${field("title")}.querySelector('textarea')`,
          "clicking the title lets me write it again",
        );
        await selectAll();
        await type("   ");
        await click(`$('task-dialog').querySelector('.paper-section h2')`);
        await wait(
          `document.activeElement === ${field("title")}.querySelector('textarea') && ${field("title")}.querySelector('textarea').validationMessage === t("이 칸을 채우세요.")`,
          "a title of spaces only is stopped at its box with the fill-in message",
        );
        check(
          !(await js(`!!$('task-dialog').querySelector('.dialog-error')`)) &&
            (await stored(card)).title === titled,
          "a title of spaces only sends nothing",
        );
        await type(titled);
        await key("Enter");
        await wait(
          `!${field("title")}.querySelector('textarea') && ${field("title")}.querySelector('.paper-prose').textContent === ${JSON.stringify(titled)}`,
          "Enter in the title box leaves it and keeps the title",
        );
        await click(
          `pick('#task-dialog .paper-side-fold button', ['＋ 링크', '+ Link'])`,
        );
        await wait(
          `document.activeElement === ${linkForm(0)}`,
          "the link form takes the cursor",
        );
        await type("그냥 말");
        await key("Enter");
        check(
          await js(
            `${linkForm(0)}.validationMessage === t("올바른 참고 링크를 입력하세요")`,
          ),
          "plain words in the link box are refused with the app's own message in the app's language",
        );
        await key("Escape");
        await click(field("ticket"));
        await type("PROJ-9");
        await key("Escape");
        await stays("Escape in the linked issue box keeps the card open");
        check(
          (await js(`${field("ticket")}.value === ""`)) &&
            !(await stored(card)).record.ticket,
          "Escape in the linked issue box takes back what was typed and saves nothing",
        );
        for (const [box, opener, what] of [
          [tagBox, tagBox, "the tag box"],
          [checkAdd, checkAdd, "the checklist add box"],
          [
            linkForm(0),
            `pick('#task-dialog .paper-side-fold button', ['＋ 링크', '+ Link'])`,
            "the link form",
          ],
          [
            askBox,
            `$('task-dialog').querySelector('.paper-ask')`,
            "the ask box",
          ],
        ]) {
          await click(opener);
          await wait(
            `document.activeElement === ${box}`,
            what + " takes the cursor",
          );
          await type("버릴 글");
          await key("Escape");
          await stays("Escape in " + what + " keeps the card open");
          check(
            await js(`${box}.value === ""`),
            "Escape in " + what + " takes back what was typed",
          );
        }
        await choose(field("status"), "cancelled");
        await wait(
          `document.activeElement === $('task-dialog').querySelector('.paper-cancel textarea')`,
          "choosing cancelled asks for the reason",
        );
        await type("버릴 이유");
        await key("Escape");
        await stays("Escape in the cancel reason keeps the card open");
        check(
          await js(
            `$('task-dialog').querySelector('.paper-cancel textarea').value === ""`,
          ),
          "Escape in the cancel reason takes back what was typed",
        );
        await click(`$('task-dialog').querySelector('.paper-memo-add')`);
        await wait(
          `document.activeElement === $('task-dialog').querySelector('.memo-on-card textarea')`,
          "the memo button opens an empty note on the card",
        );
        await type("버릴 메모");
        await js(
          `void ((window.realConfirm = confirm), (window.asked = []), (window.confirm = (message) => (asked.push(message), false)))`,
        );
        await key("Escape");
        check(
          await js(
            `$('task-dialog').querySelector('.memo-on-card textarea')?.value === "버릴 메모" && asked.join() === t("저장하지 않은 변경을 버릴까요?")`,
          ),
          "Escape in a new card note asks before throwing away what I typed and keeps it when I say no",
        );
        await js(
          `void (window.confirm = (message) => (asked.push(message), true))`,
        );
        await key("Escape");
        await js(`void (window.confirm = realConfirm)`);
        await stays("Escape in a new card note keeps the card open");
        check(
          await js(
            `!$('task-dialog').querySelector('.memo-on-card') && rpc('memo_list').then((r) => !r.notes.some((n) => n.content === "버릴 메모"))`,
          ),
          "Escape in a new card note throws that note away",
        );
        await key("Escape");
        await wait(
          `!$('task-dialog').open`,
          "Escape with no edit open closes the card",
        );
        passed.push("give up one edit with Escape and keep the card open");

        await click(`$('task-new')`);
        await wait(
          `$('task-dialog').open && $('task-dialog').querySelector('textarea[name="title"]')`,
          "the new card form opens",
        );
        await js(
          `void ((window.realConfirm = confirm), (window.asked = []), (window.confirm = (message) => (asked.push(message), false)))`,
        );
        await click(`$('task-dialog').querySelector('textarea[name="why"]')`);
        await type("쓰다 만 배경");
        await key("Escape");
        check(
          await js(
            `$('task-dialog').open && $('task-dialog').querySelector('textarea[name="why"]').value === "쓰다 만 배경" && asked.join() === t("저장하지 않은 변경을 버릴까요?")`,
          ),
          "Escape in the new card form asks before throwing away what I typed and keeps it when I say no",
        );
        await js(
          `void (window.confirm = (message) => (asked.push(message), true))`,
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "saying yes closes the form");
        await js(`void (window.confirm = realConfirm)`);
        await click(`$('task-new')`);
        await wait(
          `$('task-dialog').open && $('task-dialog').querySelector('textarea[name="title"]')`,
          "the new card form opens again",
        );
        await click(`$('task-dialog').querySelector('textarea[name="title"]')`);
        await type("엔터를 친 제목");
        await key("Enter");
        await type("\n붙여 넣은 줄");
        await click(`$('task-dialog').querySelector('textarea[name="why"]')`);
        await type("제목에서 엔터를 쳐도 만들어진다");
        await click(
          `$('task-dialog').querySelector('.paper-create button[type="submit"]')`,
        );
        await wait(
          `!$('task-dialog').open && rpc('task_list', { work_id: ${JSON.stringify(work.id)} }).then((r) => r.tasks.some((t) => t.title === "엔터를 친 제목 붙여 넣은 줄"))`,
          "Enter in the title adds no line break and a line break that comes with inserted text becomes a space, so the card is made",
        );
        passed.push("make a card after pressing Enter in its title");

        await click(
          `document.querySelector('.task-lane[data-story="${story}"] .memo-stuck')`,
        );
        await wait(
          `$('memos-dialog').open && document.querySelector('.memo-note.memo-selected')?.textContent.includes("스토리에 붙은 메모")`,
          "clicking a Story's note opens it in the memo pad",
        );
        passed.push("open a Story's note from the board");

        await click(`document.querySelector('#memos-dialog .memo-add')`);
        await wait(`$('new-memo-content')`, "the new note form opens");
        await click(`$('new-memo-content')`);
        await type("새로 쓴 메모");
        await click(`pick('#memos-dialog button', ['붙이기', 'Stick'])`);
        await wait(
          `[...document.querySelectorAll('.memo-note')].some((e) => e.textContent.includes("새로 쓴 메모"))`,
          "a new note is stuck on the pad",
        );
        const fresh = (await note("새로 쓴 메모")).id;
        await click(`${paperOf(first)}.querySelector('.memo-name')`);
        await wait(
          `${paperOf(first)}?.querySelector('input.memo-field')`,
          "clicking a name lets me rename it",
        );
        check(
          await plain(`${paperOf(first)}.querySelector('input.memo-field')`),
          "renaming keeps the paper look",
        );
        await type("이름 붙인 메모");
        await key("Enter");
        await wait(
          `rpc('memo_list').then((r) => r.notes.some((n) => n.name === "이름 붙인 메모"))`,
          "Enter saves the name",
        );
        await wait(
          `${paperOf(first)}?.querySelector('.memo-name')?.textContent === "이름 붙인 메모"`,
          "the pad shows the new name",
        );
        await click(`${paperOf(first)}.querySelector('p')`);
        await wait(
          `${paperOf(first)}?.querySelector('textarea')`,
          "clicking the text lets me edit it",
        );
        check(
          await plain(`${paperOf(first)}.querySelector('textarea')`),
          "editing keeps the paper look",
        );
        await selectAll();
        await type("먼저 쓴 메모를 고쳤다");
        await click(`document.querySelector('#memos-title')`);
        await wait(
          `rpc('memo_list').then((r) => r.notes.some((n) => n.content === "먼저 쓴 메모를 고쳤다"))`,
          "leaving the text saves it",
        );
        passed.push("write, rename and edit a note");

        check(
          !(await js(
            `document.querySelector('.memo-note').textContent.includes("먼저 쓴 메모를 고쳤다")`,
          )),
          "the edited note starts below newer ones",
        );
        await click(`pick('#memos-dialog button', ['다시 정렬', 'Re-sort'])`);
        await wait(
          `document.querySelector('.memo-note')?.textContent.includes("먼저 쓴 메모를 고쳤다")`,
          "re-sort puts the last changed note first",
        );
        passed.push("re-sort the pad by last change");

        const onStory = (await note("스토리에 붙은 메모")).id,
          menu = `${paperOf(onStory)}.querySelector('.memo-menu')`;
        await click(`${paperOf(onStory)}.querySelector('.memo-more')`);
        await wait(
          `${menu}?.matches(':popover-open')`,
          "⋯ opens the note menu",
        );
        check(
          !(await js(
            `!!document.querySelector('#memos-dialog .dialog-error')`,
          )),
          "the note menu opens without an error",
        );
        await click(
          `pick('.memo-menu:popover-open button', ['대화에 보내기', 'Send to a conversation'])`,
        );
        await wait(
          `${menu}.querySelector('select')`,
          "send offers the Work's conversations",
        );
        await key("Tab");
        await wait(
          `document.activeElement === ${menu}.querySelector('select')`,
          "Tab reaches the conversation picker",
        );
        await choose(
          `${menu}.querySelector('select')`,
          await js(`${menu}.querySelector('select').options[1].value`),
        );
        check(
          await js(`${menu}.isConnected && ${menu}.matches(':popover-open')`),
          "picking a conversation keeps the note menu open",
        );
        check(
          ["대화 열고 넣기", "Open conversation and insert"].includes(
            await js(`${menu}.querySelector('button.primary').textContent`),
          ),
          "the send button names what it will do",
        );
        await click(`document.querySelector('#memos-title')`);
        await wait(
          `!document.querySelector('.memo-menu:popover-open')`,
          "clicking elsewhere closes the menu",
        );
        passed.push("pick a conversation from a note's menu");

        await js(`${cardOf(card)}.scrollIntoView({ block: "center" })`);
        await drag(
          `${paperOf(fresh)}.querySelector('.memo-grip')`,
          cardOf(card),
        );
        await wait(
          `rpc('memo_list').then((r) => r.notes.some((n) => n.content === "새로 쓴 메모" && n.task === ${card}))`,
          "dropping a note on a card sticks it there",
        );
        await wait(
          `${cardOf(card)}.querySelector('.memo-badge')`,
          "the card shows its note",
        );
        await click(`document.querySelector('#memos-dialog .memo-close')`);
        await click(cardOf(card));
        await wait(
          `$('task-dialog').open && $('task-dialog').querySelector('.memo-on-card .memo-card-note')`,
          "the card window shows the note",
        );
        const stuck = `$('task-dialog').querySelector('.memo-card-note')`;
        await grab(`${stuck}.querySelector('.memo-grip')`);
        await carry(-200, 120);
        tasks.note(work.id, card, { append: ["끄는 동안 AI가 쓴 비고"] });
        await new Promise((resolve) => setTimeout(resolve, 3500));
        check(
          await js(
            `${stuck}.classList.contains('dragging') && !${field("note")}.textContent.includes("끄는 동안 AI가 쓴 비고")`,
          ),
          "a card is not drawn again under a note I am dragging",
        );
        await carry(-20, 20);
        await release();
        await wait(
          `rpc('memo_list').then((r) => r.notes.find((n) => n.content === "새로 쓴 메모")).then((n) => n.card_x > 0 && n.card_y > 0)`,
          "the note is kept where I dropped it",
        );
        await wait(
          `${field("note")}.textContent.includes("끄는 동안 AI가 쓴 비고") && ${stuck}.classList.contains('placed')`,
          "after the drop the card shows what the AI wrote, with the note where I dropped it",
        );
        await click(`${stuck}.querySelector('.memo-text')`);
        await wait(
          `$('task-dialog').querySelector('.memo-target select')`,
          "an opened card note offers where to stick it",
        );
        await type(" 고침");
        await key("Escape");
        await new Promise((resolve) => setTimeout(resolve, 300));
        check(
          (await js(
            `$('task-dialog').open && !$('task-dialog').querySelector('.memo-target') && ${stuck}.querySelector('.memo-text').textContent.trim() === "새로 쓴 메모"`,
          )) && (await note("새로 쓴 메모")),
          "Escape in an opened card note gives up that edit and keeps the card open",
        );
        await click(`${stuck}.querySelector('.memo-text')`);
        await wait(
          `$('task-dialog').querySelector('.memo-target select')`,
          "the card note opens again",
        );
        await key("Tab");
        await wait(
          `document.activeElement === $('task-dialog').querySelector('.memo-target select')`,
          "Tab reaches where the note is stuck",
        );
        await choose(
          `$('task-dialog').querySelector('.memo-target select')`,
          "",
        );
        await wait(`!${stuck}`, "choosing no Work takes the note off the card");
        check(
          (await note("새로 쓴 메모")).work_id === null,
          "the note is no longer on any Work",
        );
        await key("Escape");
        await wait(`!$('task-dialog').open`, "Escape closes the card");
        passed.push("stick a note on a card and take it off");

        await wait(
          `!$('my-decisions').hidden`,
          "the decisions list shows a Work waiting for me",
        );
        await click(`$('my-decisions').querySelector('summary')`);
        await wait(`$('my-decisions').open`, "the decisions list opens");
        const group = `[...document.querySelectorAll('#my-decisions-list .decision-group')].find((g) => g.textContent.includes("결재 기다리는 업무"))`;
        const wasOpen = await js(`${group}.open`);
        check(
          (await js(
            `getComputedStyle(${group}.querySelector('.decision-board')).visibility`,
          )) === "hidden" || wasOpen,
          "the board link waits for the pointer",
        );
        await hover(`${group}.querySelector('summary')`);
        await wait(
          `getComputedStyle(${group}.querySelector('.decision-board')).visibility === "visible"`,
          "pointing at a Work shows the board link",
        );
        await click(`${group}.querySelector('.decision-board')`);
        await wait(
          `$('task-board-title').textContent === "결재 기다리는 업무" && document.querySelector('.task-card')?.textContent.includes("답이 필요한 카드")`,
          "the board link opens that Work's board",
        );
        check(
          (await js(`${group}.open`)) === wasOpen,
          "the board link leaves the group as it was",
        );
        passed.push("go to a Work's board from the decisions list");

        await click(`$('new-work')`);
        await wait(`$('work-dialog').open`, "the new Work form opens");
        const stopped = async (box, what) => {
          await click(`$('work-save')`);
          await new Promise((resolve) => setTimeout(resolve, 300));
          check(
            await js(
              `$('work-dialog').open && !$('work-dialog').querySelector('.dialog-error') && $('${box}').validationMessage === t('이 칸을 채우세요.')`,
            ),
            what,
          );
        };
        await click(`$('work-title')`);
        await type("   ");
        await click(`$('work-request')`);
        await type("   ");
        await stopped(
          "work-title",
          "a Work name of spaces only is stopped at its box, in the words used for an empty box",
        );
        await click(`$('work-title')`);
        await type("새로 만든 업무");
        await stopped(
          "work-request",
          "a request of spaces only is stopped at its box too",
        );
        await click(`$('work-request')`);
        await type("사용 사례 점검으로 만든 업무");
        await js(
          `window.keptConfirm = window.confirm; window.confirmAsked = []; window.confirm = (text) => (confirmAsked.push(text), false); true`,
        );
        await key("Escape");
        await new Promise((resolve) => setTimeout(resolve, 300));
        check(
          await js(
            `$('work-dialog').open && $('work-request').value === "사용 사례 점검으로 만든 업무" && confirmAsked.length === 1`,
          ),
          "Escape on a filled new Work form asks before throwing the writing away",
        );
        await js(`window.confirm = window.keptConfirm; true`);
        await click(`$('work-save')`);
        await wait(
          `!$('work-dialog').open && $('task-board-title').textContent === "새로 만든 업무"`,
          "saving a Work opens its board",
        );
        passed.push("create a Work");

        const newRow = `[...document.querySelectorAll('.work-row')].find((row) => row.querySelector('.item')?.title === "새로 만든 업무")`;
        await hover(newRow);
        await click(`${newRow}.querySelector('.work-add')`);
        await wait(`$('new-dialog').open`, "the new conversation form opens");
        await choose(`$('agent')`, "claude");
        await click(`$('cwd')`);
        await selectAll();
        await type(dir);
        await click(`$('start')`);
        const screen = `(() => { const b = terminal.buffer.active; return Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString()).join("\\n"); })()`;
        await wait(
          `!$('new-dialog').open && ${screen}.includes("가짜 AI 준비")`,
          "starting a conversation opens the AI in the terminal",
        );
        await click(`document.querySelector('#terminal .xterm-screen')`);
        await type("안녕 집사");
        await key("Enter");
        await reached("안녕 집사\r", "typing in the terminal reaches the AI");
        passed.push("start a conversation and type to the AI");

        const before = fs.readFileSync(typed, "utf8").length;
        if (
          !(await js(
            `!!document.querySelector('#macro-keyboard [data-macro-key="plan"]')`,
          ))
        )
          await click(`$('macro-pad-toggle')`);
        await click(
          `document.querySelector('#macro-keyboard [data-macro-key="plan"]')`,
        );
        await reached(
          "jipsa",
          "a macro button puts its instruction in the conversation",
        );
        check(
          fs.readFileSync(typed, "utf8").length - before > 100,
          "the macro sent a whole instruction",
        );
        passed.push("send a macro to the conversation");

        const row = `[...document.querySelectorAll('.session-name')].find((e) => e.textContent === "기록 있는 대화")?.closest('button')`;
        if (!(await js(`!!${row}`)))
          await click(
            `[...document.querySelectorAll('.work-row')].find((r) => r.querySelector('.item')?.title === "사용 사례 업무").querySelector('button[aria-expanded="false"]')`,
          );
        await click(row);
        await wait(
          `selected === ${JSON.stringify(recorded.id)}`,
          "clicking a conversation selects it",
        );
        const stepTab = `[...document.querySelectorAll('[data-side="step-board"]')].find((b) => b.getClientRects().length)`;
        for (let i = 0; i < 3 && !(await js(`!!${stepTab}`)); i++) {
          await click(`$('conversation-dock')`);
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        await click(stepTab);
        await wait(
          `document.querySelector('#step-board-steps button')`,
          "the step board lists the recorded steps",
        );
        await click(`document.querySelector('#step-board-steps button')`);
        await wait(
          `document.querySelector('#step-board-pane')?.textContent.includes("const a = 1")`,
          "clicking a step shows what it read",
        );
        passed.push("look at a recorded step on the step board");

        await js(`void (navigator.clipboard.writeText = async () => {})`);
        if (!(await js(`${group}.open`)))
          await click(`${group}.querySelector('.decision-work')`);
        await click(
          `[...${group}.querySelectorAll('.decision-item')].find((item) => item.textContent.includes("답이 필요한 카드"))`,
        );
        await wait(
          `$('task-dialog').open && $('task-dialog').querySelector('[data-reply-text]')`,
          "a card waiting for my answer opens with an answer box",
        );
        await click(`$('task-dialog').querySelector('[data-reply-text]')`);
        await type("결제 화면까지만");
        await click(`$('task-dialog').querySelector('[data-reply="answer"]')`);
        await wait(
          `rpc('task_list', { work_id: ${JSON.stringify(other.id)} }).then((r) => r.tasks[0].record.replies.at(-1)).then((reply) => reply?.text === "결제 화면까지만" && reply.session === null)`,
          "an answer on a Work without a conversation is kept without one, whichever conversation is open",
        );
        await wait(`!$('task-dialog').open`, "sending closes the card");
        await click(`$('alert')`);
        passed.push("answer a card of a Work that has no conversation");

        await click(`$('notices-open')`);
        await wait(
          `$('notices').matches(':popover-open')`,
          "the bell opens the notice list",
        );
        await click(`$('notices-open')`);
        await wait(
          `!$('notices').matches(':popover-open')`,
          "pressing the bell again closes the notice list",
        );
        passed.push("open and close the notice list with the bell");

        const sideTerminal = `[...document.querySelectorAll('[data-side="terminal"]')].find((b) => b.getClientRects().length)`;
        for (const [trigger, menu, what, before] of [
          [
            `$('conversation-more')`,
            `conversationMenu.menu`,
            "the conversation's ⋯",
            () => {},
          ],
          [
            `$('dock-new')`,
            `document.querySelector('#dock-pane > .navigation-menu')`,
            "the side panel's ＋",
            async () => {
              await click(sideTerminal);
              await wait(
                `$('dock-new').getClientRects().length`,
                "the side panel shows its terminals",
              );
            },
          ],
        ]) {
          await before();
          await click(trigger);
          await wait(
            `${menu}.matches(':popover-open')`,
            what + " opens its menu",
          );
          await click(trigger);
          check(
            !(await js(`${menu}.matches(':popover-open')`)),
            "pressing " + what + " again closes its menu",
          );
          await click(trigger);
          await wait(
            `${menu}.matches(':popover-open')`,
            what + " opens its menu again after closing it",
          );
          await key("Escape");
          await wait(
            `!${menu}.matches(':popover-open')`,
            "Escape closes the menu of " + what,
          );
        }
        passed.push("close a menu by pressing its button again");

        const settings = (selector) =>
          `$('settings-dialog').querySelector('${selector}')`;
        const marked = `[...$('settings-dialog').querySelectorAll('nav [aria-current="true"]')].map((b) => b.dataset.section).join()`;
        await click(`$('view-menu')`);
        await wait(
          `$('settings-dialog').open`,
          "the gear opens the settings screen",
        );
        await wait(
          `${marked} === "화면"`,
          "the section list marks the section shown when the settings screen opens",
        );
        await click(settings('nav [data-section="사용법"]'));
        await wait(
          `${marked} === "사용법"`,
          "the section list marks the section it jumped to",
        );
        await wait(
          `$('settings-dialog').querySelector('.settings-guide p') && $('settings-dialog').querySelectorAll('.settings-guide ul')[0].children.length > 0 && $('settings-dialog').querySelectorAll('.settings-guide ul')[1].children.length > 0`,
          "the settings screen explains the idea, what Jipsa does and its limits",
        );
        check(
          await js(
            `["업무와 대화를 지우는 건 User만 할 수 있어요.", "매크로 관리: 자주 쓰는 지시를 매크로로 만들어 두고, 대화에서 버튼 하나로 입력칸에 넣어요."].every((line) => $('settings-dialog').textContent.includes(t(line)))`,
          ),
          "the settings screen says that only the User deletes Works and conversations, and what macros do",
        );
        await wait(
          `$('settings-dialog').querySelector('.settings-build button')?.textContent===t('업데이트 확인')`,
          "beside the build the settings screen offers to check for updates",
        );
        const latest = path.join(process.env.JIPSA_RELEASE, "Jipsa-build.txt");
        fs.writeFileSync(latest, "newer\n");
        await click(settings(".settings-build button"));
        await wait(
          `$('settings-dialog').querySelector('.dialog-error')?.textContent.includes(t(${JSON.stringify(updateFailure("Could not download"))}))`,
          "a new build that cannot be fetched is reported with the installer's reason",
        );
        check(
          await js(
            `(() => { const line = ${settings(".dialog-error")}.getBoundingClientRect(), close = ${settings(".settings-close")}.getBoundingClientRect(); return close.bottom <= line.top || close.top >= line.bottom; })()`,
          ),
          "the close button of the settings screen does not cover its error line",
        );
        await click(settings(".dialog-error"));
        await wait(
          `!${settings(".dialog-error")}`,
          "pressing an error line in a dialog takes it away",
        );
        await click(settings(".settings-build button"));
        await wait(
          settings(".dialog-error"),
          "a check that fails again says so again",
        );
        check(
          await js(
            `(() => { const nav = ${settings("nav")}.getBoundingClientRect(), panel = ${settings(".settings-panel")}.getBoundingClientRect(); return nav.width === 150 && panel.left >= nav.right && panel.width > 400; })()`,
          ),
          "an error in the settings screen keeps the section list beside the settings",
        );
        fs.writeFileSync(latest, "\n");
        await click(settings(".settings-build button"));
        await wait(
          `$('settings-dialog').querySelector('.settings-build').textContent.endsWith(t('최신 판입니다.')) && !$('settings-dialog').querySelector('.settings-build button')`,
          "pressing it asks the release for its build and says this one is the latest",
        );
        check(
          !(await js(`!!${settings(".dialog-error")}`)),
          "a new check takes the error of the one before away",
        );
        await click(settings(".settings-close"));
        await wait(`!$('settings-dialog').open`, "the settings screen closes");
        passed.push("read how to use Jipsa in the settings screen");

        const kept = () => js(`rpc('activity_settings')`);
        await click(`$('view-menu')`);
        await wait(
          `$('settings-dialog').querySelector('[data-keep="30"]')?.getAttribute('aria-checked') === "true" && $('settings-dialog').querySelector('[data-capture="true"]')?.getAttribute('aria-checked') === "true"`,
          "settings show step boards kept 30 days and recorded live",
        );
        await key("Escape");
        await wait(
          `!$('settings-dialog').open`,
          "Escape closes the settings screen",
        );
        await js(`rpc('activity_settings', { days: 45, capture: true })`);
        await click(`$('view-menu')`);
        await wait(
          `$('settings-dialog').querySelector('[data-keep="45"]')?.getAttribute('aria-checked') === "true"`,
          "a period that is not a preset shows as its own choice",
        );
        await click(settings('[data-keep="90"]'));
        await wait(
          `rpc('activity_settings').then((s) => s.days === 90)`,
          "choosing 90 days keeps step boards that long",
        );
        await wait(
          `document.activeElement === ${settings('[data-keep="90"]')} && ${marked}.length > 0`,
          "a choice keeps the keyboard focus and the section list stays marked",
        );
        await key("Tab");
        await key("Enter");
        await wait(
          `rpc('activity_settings').then((s) => s.days === null)`,
          "unlimited keeps step boards forever",
        );
        await wait(
          `document.activeElement === ${settings('[data-keep="forever"]')}`,
          "a choice made with the keyboard keeps the focus",
        );
        await click(settings('[data-capture="false"]'));
        await wait(
          `rpc('activity_settings').then((s) => s.capture === false)`,
          "live recording can be turned off",
        );
        check(
          (await kept()).days === null,
          "turning recording off keeps the period",
        );
        passed.push("choose how long step boards are kept");

        await click(settings('[data-idle="false"]'));
        await wait(
          `rpc('claude_settings').then((s) => s.idle_compaction === false)`,
          "compaction while idle can be turned off for Claude",
        );
        await key("Escape");
        await wait(`!$('settings-dialog').open`, "the settings screen closes");
        await click(`$('view-menu')`);
        await wait(
          `$('settings-dialog').querySelector('[data-idle="false"]')?.getAttribute('aria-checked') === "true"`,
          "the settings screen shows compaction while idle off when reopened",
        );
        await click(settings('[data-idle="true"]'));
        await wait(
          `rpc('claude_settings').then((s) => s.idle_compaction === true)`,
          "compaction while idle can be turned back on",
        );
        await key("Escape");
        passed.push("turn Claude's compaction while idle off and on");

        fs.writeFileSync(
          path.join(dir, "usecases.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        await js(
          `Promise.all(listing.sessions.filter((s) => s.runtime === "running").map((s) => rpc("stop", { session: s.id })))`,
        );
        console.log(JSON.stringify({ result: "pass", dir, usecases: passed }));
        clearTimeout(timer);
        app.quit();
      } catch (error) {
        console.error(error, { passed, dir });
        clearTimeout(timer);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})();
