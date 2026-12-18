require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

process.env.JIPSA_DATA_DIR = mkdtempSync(join(tmpdir(), "jipsa-theme-"));
setTimeout(() => app.exit(1), 170000);

async function checkThemes(workId) {
  const { workStatuses } = await import("./packages/works/shared.js");
  const { viewChoices, applyTheme } = await import("./settings/choices.js");
  const themes = viewChoices.find(
    (choice) => choice.key === "jipsa.view.theme",
  );
  if (!themes.options.some(([name]) => name === themes.fallback))
    throw Error("Theme choices are missing the default palette");
  const canvas = document.createElement("canvas").getContext("2d", {
    willReadFrequently: true,
  });
  function luminance(color) {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, alpha] = canvas.getImageData(0, 0, 1, 1).data;
    if (alpha !== 255)
      throw Error("Expected opaque text or background: " + color);
    const linear = (byte) => {
      const value = byte / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  }

  await refresh();
  collapsedWorks.delete(workId);
  await openWorkBoard(workId);
  await refreshDocuments();
  const failures = [],
    palettes = new Map();
  const palettesToCheck = [...themes.options.map(([theme]) => theme), "dark"];
  function selectTheme(theme) {
    const dark = theme === "dark";
    localStorage.setItem("jipsa.view.mode", dark ? "dark" : "light");
    localStorage.setItem(themes.key, dark ? themes.fallback : theme);
    applyTheme();
    if (
      document.documentElement.dataset.mode !== (dark ? "dark" : "light") ||
      document.documentElement.dataset.theme !==
        (dark ? themes.fallback : theme)
    )
      throw Error("Could not select theme: " + theme);
  }
  function check(theme, label, foreground, background = foreground) {
    if (!foreground) throw Error("Missing " + label);
    while (getComputedStyle(background).backgroundColor === "rgba(0, 0, 0, 0)")
      background = background.parentElement;
    const a = luminance(getComputedStyle(foreground).color);
    const b = luminance(getComputedStyle(background).backgroundColor);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5)
      failures.push(theme + " " + label + " " + ratio.toFixed(3));
  }
  for (const theme of palettesToCheck) {
    selectTheme(theme);
    const body = document.documentElement,
      primary = document.getElementById("welcome-new");
    const palette = [
      getComputedStyle(body).color,
      getComputedStyle(body).backgroundColor,
      getComputedStyle(primary).backgroundColor,
    ].join("/");
    if (palettes.has(palette))
      throw Error(
        theme + " renders the same palette as " + palettes.get(palette),
      );
    palettes.set(palette, theme);
    check(theme, "body", body);
    check(theme, "primary button", primary);
    check(theme, "sidebar", document.getElementById("navigation-counts"));
    for (const state of ["ready", "review"]) {
      check(
        theme,
        "document " + state,
        document.querySelector(
          "#work-document-list .document-badges .state-badge." + state,
        ),
      );
    }
    check(theme, "alert", document.getElementById("alert"));
  }
  for (const state of workStatuses) {
    await rpc("work_status", { work_id: workId, status: state });
    await refresh();
    await openWorkBoard(workId);
    const badge = document.querySelector("#task-work-status." + state);
    for (const theme of palettesToCheck) {
      selectTheme(theme);
      check(theme, "board " + state, badge);
      check(
        theme,
        "sidebar " + state,
        document.querySelector(".work-meta .work-state." + state),
      );
    }
  }
  if (failures.length)
    throw Error("Text contrast below 4.5:1\n" + failures.join("\n"));
  return palettesToCheck.length;
}

async function run() {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkDocuments,
    DocumentStatus,
  } = require("../dist/packages/application");
  const dir = process.env.JIPSA_DATA_DIR;
  const repo = new SqliteRepository(join(dir, "work.db"));
  const { work } = await new Workspace(repo).dispatch("create_work", {
    title: "Contrast",
    brief: "Contrast samples",
    references: [],
  });
  try {
    for (const state of ["ready", "review"]) {
      const file = join(dir, state + ".txt");
      writeFileSync(file, state);
      const doc = new WorkDocuments(repo).register(work.id, "plan", file);
      new DocumentStatus(repo).record(
        work.id,
        doc.document_id,
        1,
        state,
        "Contrast check",
        0,
        "user",
      );
    }
  } finally {
    repo.close();
  }
  app.once("browser-window-created", (_, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const count = await win.webContents.executeJavaScript(
          `(${checkThemes})(${JSON.stringify(work.id)})`,
        );
        const cdp = win.webContents.debugger;
        cdp.attach("1.3");
        const mode = async (scheme) => {
          await cdp.sendCommand("Emulation.setEmulatedMedia", {
            features: [{ name: "prefers-color-scheme", value: scheme }],
          });
          await new Promise((resolve) => setTimeout(resolve, 200));
          return win.webContents.executeJavaScript(
            "document.documentElement.dataset.mode",
          );
        };
        await win.webContents.executeJavaScript(
          "localStorage.setItem('jipsa.view.mode','system');import('./settings/choices.js').then((m)=>m.applyTheme())",
        );
        if (
          (await mode("dark")) !== "dark" ||
          (await mode("light")) !== "light"
        )
          throw Error(
            "Follow system does not switch with the system appearance",
          );
        const dark = await win.webContents.executeJavaScript(
          `localStorage.setItem('jipsa.view.mode','dark');import('./settings/choices.js').then((m)=>{m.applyTheme();
          const paper=document.createElement('div'),key=document.createElement('button');paper.dataset.color='pink';paper.style.background='var(--paper)';key.className='macro-key macro-command';document.body.append(paper,key);
          const light=(e)=>{const [r,g,b]=getComputedStyle(e).backgroundColor.match(/\\d+/g).map(Number);return (r+g+b)/3},out={paper:light(paper),strip:getComputedStyle(paper).boxShadow.includes('inset'),key:light(key)};paper.remove();key.remove();return out})`,
        );
        if (dark.paper > 60 || !dark.strip || dark.key > 80)
          throw Error(
            "In dark mode post-its are grey cards with a colour strip and shell keys stay dark: " +
              JSON.stringify(dark),
          );
        const note = await win.webContents.executeJavaScript(
          "import('./settings/menu.js').then((m)=>{m.drawSettings();return document.getElementById('settings-theme').closest('.settings-row').querySelector('small')?.textContent||''})",
        );
        if (!note)
          throw Error("The theme setting says it applies in light mode only");
        console.log("Text contrast passed for " + count + " themes");
        app.exit(0);
      } catch (error) {
        console.error(error);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
}
run().catch((error) => {
  console.error(error);
  app.exit(1);
});
