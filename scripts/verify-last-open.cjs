require("./hidden-windows.cjs");
const { app, dialog } = require("electron");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-last-open-"));
process.env.JIPSA_DATA_DIR = dir;
const lastOpenPath = path.join(dir, "last-open.json");
const timeout = setTimeout(() => {
  console.error("last-open verification timed out");
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence"),
    { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    service = new Workspace(repo);
  const { work } = await service.dispatch("create_work", {
    title: "지난번 업무",
    brief: "다시 열기 확인",
    references: [],
  });
  const session = async (agent, title, workId = null) => {
    const { session } = await service.dispatch("session", {
      agent,
      cwd: dir,
      work_id: workId,
      title,
    });
    if (agent === "claude")
      repo.update(
        "sessions",
        { id: session.id },
        { provider_session_id: randomUUID(), launched_at: Date.now() / 1000 },
      );
    return session.id;
  };
  const withWork = await session("claude", "업무 대화", work.id),
    shell = await session("shell", "셸 대화"),
    second = await session("claude", "두 번째 대화"),
    closed = await session("claude", "꺼져 있던 대화");
  repo.close();
  fs.writeFileSync(path.join(dir, "language.json"), JSON.stringify("ko"));
  fs.writeFileSync(
    lastOpenPath,
    JSON.stringify([withWork, shell, second, "gone"]),
  );
  const fixture = path.join(dir, "fixture-cli");
  fs.writeFileSync(fixture, "#!/bin/sh\nexec sleep 300\n");
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  let shown = null;
  app.on("will-quit", () => {
    clearTimeout(timeout);
    const saved = JSON.parse(fs.readFileSync(lastOpenPath, "utf8"));
    const kept =
      saved.length === 2 &&
      [withWork, second].every((id) => saved.includes(id));
    if (!shown || !kept) {
      console.error(Error("last open " + JSON.stringify({ shown, saved })));
      app.exit(1);
      return;
    }
    console.log(
      JSON.stringify({
        result: "pass",
        dataDir: dir,
        checks: [
          "the footer counts the conversations open at the last quit, skipping missing ones",
          "each row names its Work or says it has none",
          "a row reopens that conversation and the count drops",
          "reopen all opens the rest, each where it was (side panel or center), and the link disappears",
          "clear list hides the link without opening anything, and the list is not handed to the next start",
          "the last-open and running menus open clear of their own link, and pressing the link again only closes the menu",
          "the footer shows the whole count in English too",
          "quitting saves the conversations running at that moment",
        ],
      }),
    );
    app.exit(0);
  });
  app.once("browser-window-created", (_, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const lastLink = `document.querySelector("#navigation-counts .last-open")`,
          lastMenu = `document.querySelector(".last-open-menu")`;
        const pressLastLink = async () => {
          const at = await win.webContents.executeJavaScript(
            `(() => { const r = ${lastLink}.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`,
          );
          win.webContents.sendInputEvent({ type: "mouseMove", ...at });
          for (const type of ["mouseDown", "mouseUp"])
            win.webContents.sendInputEvent({
              type,
              ...at,
              button: "left",
              clickCount: 1,
            });
          await new Promise((resolve) => setTimeout(resolve, 300));
        };
        await win.webContents.executeJavaScript(
          `(async () => { for (let i = 0; i < 1200 && !(build && listing.sessions.length && ${lastLink}); i++) await new Promise((r) => setTimeout(r, 50)); })()`,
        );
        const footer = await win.webContents.executeJavaScript(
          `(() => { const counts = $("navigation-counts"), link = ${lastLink}, words = [counts.firstChild.textContent, link.textContent]; counts.firstChild.textContent = "Running 0"; link.textContent = "Last time 2"; const fits = counts.scrollWidth <= counts.clientWidth && link.getBoundingClientRect().right <= counts.getBoundingClientRect().right; [counts.firstChild.textContent, link.textContent] = words; return fits; })()`,
        );
        if (!footer)
          throw Error(
            "the English footer cuts the count of last-open conversations",
          );
        win.webContents.focus();
        await pressLastLink();
        const opened = await win.webContents.executeJavaScript(
          `(() => { const m = ${lastMenu}.getBoundingClientRect(), l = ${lastLink}.getBoundingClientRect(); return { open: ${lastMenu}.matches(":popover-open"), covers: m.left < l.right && m.right > l.left && m.top < l.bottom && m.bottom > l.top }; })()`,
        );
        if (!opened.open || opened.covers)
          throw Error(
            "the last-open menu does not open clear of its own link: " +
              JSON.stringify(opened),
          );
        await pressLastLink();
        const pressedAgain = await win.webContents.executeJavaScript(
          `({ open: ${lastMenu}.matches(":popover-open"), link: ${lastLink}?.textContent ?? null })`,
        );
        if (pressedAgain.open || pressedAgain.link !== "지난번 2")
          throw Error(
            "pressing the last-open link again does not just close its menu: " +
              JSON.stringify(pressedAgain),
          );
        shown = await win.webContents.executeJavaScript(`(async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const link = () => document.querySelector("#navigation-counts .last-open");
          const menu = () => document.querySelector(".last-open-menu");
          const running = (id) => listing.sessions.find((s) => s.id === id)?.runtime === "running";
          const until = async (check, label) => {
            for (let i = 0; i < 1200; i++) {
              if (check()) return;
              await wait(50);
            }
            throw Error(label + " " + JSON.stringify({ counts: $("navigation-counts").textContent, running: listing.sessions.filter((s) => s.runtime === "running").map((s) => s.title) }));
          };
          const choose = async (text) => {
            link().click();
            await until(() => menu().matches(":popover-open"), "menu opens for " + text);
            [...menu().querySelectorAll("button")].find((b) => b.textContent.includes(text)).click();
          };
          await until(() => build && listing.sessions.length && link(), "last open link");
          const counts = $("navigation-counts").querySelector(".count-link");
          if (counts) throw Error("a running count is a link before anything runs");
          const shown = { link: link().textContent, rows: [...menu().querySelectorAll("button")].map((b) => b.textContent) };
          await choose("업무 대화");
          await until(() => running("${withWork}") && selected === "${withWork}" && link()?.textContent === "지난번 1", "reopen one");
          const runningLink = () => $("navigation-counts").querySelector(".count-link");
          await until(() => runningLink()?.textContent === "실행 중 1", "the running count becomes a link");
          runningLink().click();
          const menus = () => [...document.querySelectorAll(".last-open-menu")].filter((m) => m.matches(":popover-open"));
          await until(() => menus().length === 1 && menus()[0].textContent.includes("업무 대화") && menus()[0].textContent.includes("지난번 업무"), "the running menu lists the conversation with its Work");
          const menuBox = menus()[0].getBoundingClientRect(), linkBox = runningLink().getBoundingClientRect();
          if (menuBox.left < linkBox.right && menuBox.right > linkBox.left && menuBox.top < linkBox.bottom && menuBox.bottom > linkBox.top) throw Error("the running menu covers its own link");
          menus()[0].hidePopover();
          localStorage.setItem("jipsa.layouts", JSON.stringify({ "": { side: ["${second}"] } }));
          await choose("모두 다시 열기");
          await until(() => running("${second}") && !link(), "reopen all");
          await wait(600);
          if (running("${shell}")) throw Error("reopening all started a plain terminal too");
          await until(() => dock.open.includes("${second}") && !centerTabs.includes("${second}") && !centerTabs.includes("${shell}"), "a conversation that was in the side panel reopens there, and a plain terminal is not reopened");
          const { drawWorks } = await import("./works/index.js");
          const { setLastOpen } = await import("./conversations/running.js");
          setLastOpen(["${closed}"]);
          drawWorks();
          await choose("목록 지우기");
          await wait(300);
          if (link() || running("${closed}")) throw Error("clear list");
          const nextStart = (await window.jipsa.bootstrap()).lastOpen;
          if (nextStart.length) throw Error("the cleared list is still handed to the next start: " + JSON.stringify(nextStart));
          return shown;
        })()`);
        const rows = shown.rows;
        if (
          shown.link !== "지난번 2" ||
          !rows.some(
            (r) => r.includes("업무 대화") && r.includes("지난번 업무"),
          ) ||
          rows.some((r) => r.includes("셸 대화")) ||
          !rows.some((r) => r.includes("두 번째 대화")) ||
          rows.some((r) => r.includes("꺼져 있던 대화"))
        )
          throw Error("last open menu " + JSON.stringify(shown));
        app.quit();
      } catch (error) {
        console.error(error);
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
