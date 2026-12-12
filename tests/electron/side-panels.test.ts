import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRendererModule } from "./renderer-module";

const renderer = join(__dirname, "../../apps/desktop/renderer");

test("every side panel in the panel table is a switch button, hides the others in CSS and hides with the conversation view", () => {
  const { sidePanels } = loadRendererModule(
    "side.js",
    {
      "./common.js": { $: () => ({}), error: () => {} },
      "./daily.js": {},
      "./dock.js": {},
      "./documents/index.js": {},
      "./step-board/pane.js": {},
    },
    { document: { querySelectorAll: () => [] } },
  );
  const css = readFileSync(join(renderer, "style.css"), "utf8");
  const html = readFileSync(join(renderer, "index.html"), "utf8");
  const others = Object.entries(sidePanels as Record<string, string>).filter(
    ([pane]) => pane !== "documents",
  );
  assert.ok(others.length > 0);
  for (const [pane, element] of others)
    for (const selector of [
      `#document-split[data-pane="${pane}"] #documents-pane`,
      `#document-split:not([data-pane="${pane}"]) #${element}`,
      `#document-split[data-view="conversation"] #${element}`,
    ])
      assert.ok(
        css.includes(selector + ",") || css.includes(selector + " {"),
        "style.css lacks " + selector,
      );
  const hidingDocuments = [
    ...css.matchAll(/#document-split\[data-pane="([^"]+)"\] #documents-pane/g),
  ].map((found) => found[1]);
  assert.deepEqual(hidingDocuments.sort(), others.map(([pane]) => pane).sort());
  const switches = [
    ...html.matchAll(/<span class="side-switch"[^>]*>([\s\S]*?)<\/span>/g),
  ].map((group) =>
    [...group[1].matchAll(/data-side="([^"]+)"/g)].map((found) => found[1]),
  );
  assert.ok(switches.length > 0);
  for (const group of switches)
    assert.deepEqual(group.sort(), Object.keys(sidePanels).sort());
  for (const element of Object.values(sidePanels as Record<string, string>))
    assert.ok(html.includes(`id="${element}"`), "index.html lacks " + element);
});
