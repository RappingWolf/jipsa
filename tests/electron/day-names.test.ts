import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRendererModule } from "./renderer-module";

test("today and yesterday are named by calendar day in every list, and older days are not", () => {
  const { dayName } = loadRendererModule("time.js", {
    "./common.js": { exposeToScripts: () => {} },
    "./i18n.js": { t: (s: string) => s, uiLanguage: "ko" },
  });
  const day = (daysBack: number, hours: number) => {
    const at = new Date();
    at.setDate(at.getDate() - daysBack);
    at.setHours(hours, 0, 0, 0);
    return at.getTime() / 1000;
  };
  assert.equal(dayName(day(0, 0)), "오늘");
  assert.equal(dayName(day(1, 23)), "어제");
  assert.equal(dayName(day(1, 0)), "어제");
  assert.equal(dayName(day(2, 23)), "");
});
