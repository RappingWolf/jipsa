require("./hidden-windows.cjs");
const { app, shell } = require("electron");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const revealed = [],
  opened = [];
shell.showItemInFolder = (file) => revealed.push(file);
shell.openPath = async (file) => {
  opened.push(file);
  return "";
};
shell.openExternal = async (url) => {
  opened.push(url);
};
const dir = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-link-menu-")),
);
process.env.JIPSA_DATA_DIR = dir;
fs.writeFileSync(path.join(dir, "language.json"), '"ko"');
fs.mkdirSync(path.join(dir, "docs"));
fs.writeFileSync(path.join(dir, "docs", "plan.md"), "# plan\n");
const file = path.join(dir, "docs", "plan.md"),
  written = file + ":3";
let win;
const timeout = setTimeout(
  () => finish(Error("terminal link menu verification timed out")),
  90000,
);
async function finish(error) {
  clearTimeout(timeout);
  if (error) console.error(error, dir);
  try {
    await win?.webContents.executeJavaScript('rpc("stop")');
  } catch {}
  app.exit(error ? 1 : 0);
}
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence"),
    { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db"));
  const { session } = await new Workspace(repo).dispatch("session", {
    agent: "shell",
    cwd: dir,
  });
  repo.close();
  require("../dist/packages/agents").executable = () => "/bin/sh";
  app.once("browser-window-created", (_, window) => {
    win = window;
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(`(async () => {${code}})()`);
        const pause = (ms) => new Promise((r) => setTimeout(r, ms));
        const cdp = win.webContents.debugger;
        cdp.attach("1.3");
        await cdp.sendCommand("Emulation.setFocusEmulationEnabled", {
          enabled: true,
        });
        win.webContents.focus();
        const setup = () =>
          js(`
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          window.until=async(check,label)=>{for(let i=0;i<400;i++){if(check())return;await wait(50)}throw Error(label)};
          await until(()=>build&&listing.sessions.length&&!refreshPromise,'bootstrap');
          await selectSession(${JSON.stringify(session.id)});await launch();
          await until(()=>terminalSessions.get(selected)?.ready,'shell did not start');
          window.copied=[];navigator.clipboard.writeText=async text=>{copied.push(text)};
          window.typed=[];terminal.onData(data=>typed.push(data));
          terminal.input(${JSON.stringify(`clear; printf 'docs/plan.md\\n./docs\\nhttps://example.com/a\\njipsa://task/7\\nplain words\\n${written}\\n'\r`)});
          window.spot=(text,at=2)=>{const b=terminal.buffer.active,r=terminal.element.querySelector('.xterm-screen').getBoundingClientRect();for(let y=0;y<terminal.rows;y++)if(b.getLine(b.viewportY+y)?.translateToString(true)===text)return {x:Math.round(r.left+(at-0.5)*r.width/terminal.cols),y:Math.round(r.top+(y+0.5)*r.height/terminal.rows)};return null};
          await until(()=>spot(${JSON.stringify(written)}),'printed lines not on screen');
          window.linkMenu=()=>[...document.querySelectorAll('.navigation-menu:popover-open')].find(m=>/복사$/.test(m.lastChild?.textContent));
          window.items=()=>[...linkMenu().querySelectorAll('button')].map(b=>b.textContent);
          window.item=label=>{const r=[...linkMenu().querySelectorAll('button')].find(b=>b.textContent.startsWith(label)).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}};
          window.areaMenu=()=>[...document.querySelectorAll('.navigation-menu:popover-open')].find(m=>m.textContent.includes('메모 접기 버튼'));
          window.reported=from=>typed.slice(from).some(d=>d.startsWith('\\x1b[<2;'));
        `);
        await setup();
        const press = async (at, button = "right", modifiers = []) => {
          for (const type of ["mouseMove", "mouseDown", "mouseUp"])
            win.webContents.sendInputEvent({
              type,
              x: at.x,
              y: at.y,
              button,
              clickCount: 1,
              modifiers,
            });
          await pause(300);
        };
        const spot = (text) => js(`return spot(${JSON.stringify(text)})`);
        const menuItems = () => js(`return linkMenu()&&items()`);
        const choose = async (label) =>
          press(await js(`return item(${JSON.stringify(label)})`), "left");
        const check = (ok, label, detail) => {
          if (!ok) throw Error(label + " " + JSON.stringify(detail ?? ""));
        };
        const result = {};

        await press(await spot("docs/plan.md"));
        let items = await menuItems();
        check(
          JSON.stringify(items) ===
            JSON.stringify(["열기⌘ 클릭", "Finder에서 보기", "경로 복사"]),
          "a right click on a file path opens the file menu",
          items,
        );
        check(
          await js(
            `const r=linkMenu().getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&!terminal.hasSelection()`,
          ),
          "the menu stays inside the window and leaves no word selected",
        );
        fs.writeFileSync(
          path.join(os.tmpdir(), "link-menu.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        await choose("Finder에서 보기");
        check(
          JSON.stringify(revealed) === JSON.stringify([file]) &&
            !opened.length &&
            !(await menuItems()),
          "Show in Finder reveals a .md file instead of opening it",
          { revealed, opened },
        );
        result.file_menu = result.show_in_finder = true;

        await press(await spot("docs/plan.md"));
        await choose("경로 복사");
        check(
          JSON.stringify(await js("return copied")) === JSON.stringify([file]),
          "Copy path on a relative path copies the absolute path",
          await js("return copied"),
        );
        await press(await spot(written));
        await choose("경로 복사");
        check(
          (await js("return copied.at(-1)")) === written,
          "Copy path on a path starting with / copies it as written",
          await js("return copied"),
        );
        result.copy_path = true;

        await press(await spot("./docs"));
        items = await menuItems();
        check(
          JSON.stringify(items) ===
            JSON.stringify(["Finder에서 열기", "경로 복사"]),
          "a right click on a folder path opens the folder menu",
          items,
        );
        const revealedBefore = revealed.length;
        await choose("Finder에서 열기");
        check(
          opened.at(-1) === path.join(dir, "docs") &&
            revealed.length === revealedBefore,
          "Open in Finder opens the folder itself",
          { opened, revealed },
        );
        await press(await js(`return spot("./docs", 4)`), "left", ["meta"]);
        check(
          revealed.at(-1) === path.join(dir, "docs") &&
            revealed.length === revealedBefore + 1,
          "Command-click on a folder still shows it in its parent",
          revealed,
        );
        result.folder_menu = true;

        await press(await spot("https://example.com/a"));
        items = await menuItems();
        check(
          JSON.stringify(items) === JSON.stringify(["열기", "주소 복사"]),
          "a right click on a web address opens the address menu",
          items,
        );
        await choose("주소 복사");
        check(
          (await js("return copied.at(-1)")) === "https://example.com/a",
          "Copy address copies the address",
        );
        await press(await spot("https://example.com/a"));
        await choose("열기");
        check(
          opened.at(-1) === "https://example.com/a",
          "Open opens the address",
          opened,
        );
        await press(await spot("jipsa://task/7"));
        items = await menuItems();
        check(
          JSON.stringify(items) === JSON.stringify(["열기", "링크 복사"]),
          "a right click on a jipsa link opens the link menu",
          items,
        );
        await choose("링크 복사");
        check(
          (await js("return copied.at(-1)")) === "jipsa://task/7",
          "Copy link copies the link",
        );
        result.address_menu = result.jipsa_menu = true;

        await press(await spot("plain words"));
        check(
          !(await menuItems()) &&
            (await js("return terminal.getSelection()")) === "plain",
          "a right click on plain text opens no menu and still selects the word",
          await js("return terminal.getSelection()"),
        );
        await js("terminal.clearSelection()");
        result.plain_text_unchanged = true;

        await press(await spot("docs/plan.md"));
        check(await menuItems(), "menu before Esc");
        const typedBefore = await js("return typed.length");
        for (const type of ["keyDown", "keyUp"])
          win.webContents.sendInputEvent({ type, keyCode: "Escape" });
        await pause(300);
        check(
          !(await menuItems()) &&
            (await js("return typed.length")) === typedBefore &&
            (await js("return document.activeElement===terminal.textarea")),
          "Esc closes the menu, sends nothing to the terminal and gives focus back",
          await js("return typed"),
        );
        await press(await spot("docs/plan.md"));
        check(await menuItems(), "menu before an outside click");
        await press(
          await js(
            `const r=terminal.element.getBoundingClientRect();return {x:Math.round(r.right-20),y:Math.round(r.bottom-20)}`,
          ),
          "left",
        );
        check(
          !(await menuItems()),
          "a click in the terminal outside the menu closes it",
        );
        result.esc_and_outside_close = true;

        const before = opened.length;
        await press(await spot("docs/plan.md"), "left", ["meta"]);
        await press(await spot("docs/plan.md"), "left", ["control"]);
        check(
          JSON.stringify(opened.slice(before)) ===
            JSON.stringify([file, file]) && !(await menuItems()),
          "Command- and Control-click still open the file without a menu",
          opened,
        );
        result.modifier_click_unchanged = true;

        const escape = async () => {
          for (const type of ["keyDown", "keyUp"])
            win.webContents.sendInputEvent({ type, keyCode: "Escape" });
          await pause(300);
        };
        let from = await js("return typed.length");
        await press(await spot("plain words"));
        check(
          await js("return !!areaMenu()"),
          "on a Mac a right click on plain terminal text opens the conversation area menu",
        );
        await escape();
        check(
          !(await js("return !!areaMenu()")) &&
            !(await js(
              `return typed.slice(${from}).join('').includes('\\x1b')`,
            )),
          "Esc closes the area menu and sends no Esc to the CLI",
          await js("return typed"),
        );
        await js("terminal.clearSelection()");
        result.area_menu_esc = true;

        const mouseReports = async (windows) => {
          await js("terminal.write('\\x1b[?1000h\\x1b[?1006h',()=>{})");
          await pause(200);
          from = await js("return typed.length");
          await press(await spot("docs/plan.md"));
          check(
            (await menuItems()) && !(await js(`return reported(${from})`)),
            "a right click on a link opens only the link menu and reaches no CLI that asked for mouse reports",
            await js("return typed"),
          );
          await escape();
          from = await js("return typed.length");
          await press(await spot("plain words"));
          check(
            (await js(`return reported(${from})`)) &&
              !(await menuItems()) &&
              (await js("return !!areaMenu()")) === !windows,
            windows
              ? "on Windows a right click on plain terminal text goes to the CLI and opens no area menu"
              : "on a Mac a right click on plain terminal text still reaches the CLI and opens the area menu",
            await js("return typed"),
          );
          if (!windows) await escape();
          await js("terminal.write('\\x1b[?1000l\\x1b[?1006l',()=>{})");
        };
        await mouseReports(false);
        result.mac_right_click = true;

        await js(`await new Promise(done => terminal.write(
          '\\r\\n  docs/\\r\\n  plan.md\\r\\n  (https://example.test/reports/\\r\\n  example.html)\\r\\n  (jipsa://task/\\r\\n  7)', done))`);
        for (const [row, label, target] of [
          ["  docs/", "경로 복사", file],
          ["  plan.md", "경로 복사", file],
          [
            "  example.html)",
            "주소 복사",
            "https://example.test/reports/example.html",
          ],
          ["  7)", "링크 복사", "jipsa://task/7"],
        ]) {
          const count = await js("return copied.length");
          await press(await js(`return spot(${JSON.stringify(row)}, 3)`));
          await choose(label);
          check(
            (await js(`return copied[${count}]`)) === target,
            "Copy on a continuation returns the entire target",
            { row, target, copied: await js("return copied.at(-1)") },
          );
        }
        result.wrapped_link_copy = true;

        const quoted = path.join(dir, "docs", "report0194", "plan.md");
        fs.mkdirSync(path.dirname(quoted));
        fs.writeFileSync(quoted, "# plan\n");
        const pairs = await js(
          'return (await import("./links.js")).linkQuotePairs',
        );
        for (const [open, close] of [...pairs, ["", ""]]) {
          const rows = [
            `  open ${open}docs/report0194/plan.md${close}`,
            `  open ${open}docs/report019`,
            `    4/plan.md${close}`,
          ];
          await js(
            `await new Promise(done => terminal.write(${JSON.stringify("\x1b[2J\x1b[H" + rows.join("\r\n"))}, done))`,
          );
          for (const row of rows) {
            const at = await js(`return spot(${JSON.stringify(row)}, 10)`);
            const before = opened.length;
            await press(at, "left", ["meta"]);
            check(opened[before] === quoted, "open the whole file", row);
            const count = await js("return copied.length");
            await press(at);
            await choose("경로 복사");
            check(
              (await js(`return copied[${count}]`)) === quoted,
              "copy the complete path without quotes",
              row,
            );
          }
        }
        for (const [tail, expected] of [
          ["/plan.md", [quoted, quoted]],
          [file, [path.dirname(quoted), file]],
        ]) {
          const rows = ["  open docs/report0194", "  " + tail];
          await js(
            `await new Promise(done => terminal.write(${JSON.stringify("\x1b[2J\x1b[H" + rows.join("\r\n"))}, done))`,
          );
          for (const [i, row] of rows.entries()) {
            const at = await js(`return spot(${JSON.stringify(row)}, 10)`);
            const actions =
              expected[i] === path.dirname(quoted) ? revealed : opened;
            const before = actions.length;
            await press(at, "left", ["meta"]);
            check(
              actions[before] === expected[i],
              "open the same path as copy",
              { row, tail, last: actions.at(-1), expected: expected[i] },
            );
            const count = await js("return copied.length");
            await press(at);
            await choose("경로 복사");
            check(
              (await js(`return copied[${count}]`)) === expected[i],
              "a slash can continue a file or begin a separate absolute path",
              row,
            );
          }
        }
        result.quoted_path = true;
        result.quote_pairs = pairs.length;

        await js('await rpc("stop")');
        await cdp.sendCommand("Emulation.setUserAgentOverride", {
          userAgent: await js("return navigator.userAgent"),
          platform: "Win32",
        });
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await setup();
        check(
          await js("return navigator.platform==='Win32'"),
          "Windows platform stub",
        );
        await mouseReports(true);
        result.windows_right_click = true;
        console.log("PASS", JSON.stringify({ ...result, isolatedData: dir }));
        await finish();
      } catch (error) {
        await finish(error);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch(finish);
