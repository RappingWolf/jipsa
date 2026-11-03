require("../hidden-windows.cjs");
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const [html, out] = process.argv.slice(2);
setTimeout(() => app.exit(1), 45000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 900, height: 700, show: false });
  await win.loadURL(pathToFileURL(html).href);
  const marks = await win.webContents.executeJavaScript(`(() => {
    const find = (text) => {
      const range = document.createRange();
      range.selectNodeContents([...document.querySelectorAll("li,b")].find((e) => e.textContent.includes(text)));
      return range.getBoundingClientRect();
    };
    const mark = (r, n) => {
      const ring = document.createElement("div");
      Object.assign(ring.style, { position: "absolute", left: r.left - 8 + "px", top: r.top - 3 + "px", width: r.width + 16 + "px", height: r.height + 6 + "px", border: "3px solid #e5484d", borderRadius: "14px" });
      const badge = document.createElement("div");
      badge.textContent = n;
      Object.assign(badge.style, { position: "absolute", left: r.left - 22 + "px", top: r.top - 18 + "px", width: "22px", height: "22px", borderRadius: "50%", background: "#e5484d", color: "#fff", font: "bold 13px/22px sans-serif", textAlign: "center" });
      document.body.append(ring, badge);
      return { x: Math.max(0, r.left - 60), y: Math.max(0, r.top - 40), width: r.width + 140, height: r.height + 80 };
    };
    return [mark(find("일반 카드 수수료"), "1"), mark(find("결제"), "2")];
  })()`);
  await new Promise((r) => setTimeout(r, 200));
  fs.mkdirSync(out, { recursive: true });
  for (const [i, rect] of marks.entries()) {
    const image = await win.webContents.capturePage({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
    fs.writeFileSync(path.join(out, `${i + 1}.png`), image.toPNG());
  }
  app.exit(0);
});
