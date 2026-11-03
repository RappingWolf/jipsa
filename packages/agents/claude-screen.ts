const leftKey = /^\x1b[[O]D$/,
  report = /^\x1b\[(?:[IO]|<[\d;]+[Mm]|M[\s\S]{3})$/,
  titles = /\x1b\][02];([^\x07\x1b]*)(?:\x07|\x1b\\)/g,
  leaving = /[\r\x03\x04\x1a]$/,
  agentList = /(?:^|· )claude agents$/,
  named = (title: string) => title.replace(/^[^\p{L}\p{N}]+/u, "");

export const claudeScreenTimes = {
    hold: 1500,
    leave: 2000,
    again: 700,
    escape: 600,
    back: 5000,
    window: 60000,
  },
  claudeScreenBounces = 5;

export function claudeScreen(act: {
  write(text: string): void;
  leave(): void;
  stray(): void;
  background(): boolean;
}) {
  let listing = false,
    left = 0,
    stuck = false,
    typed = false,
    lastLeft = false,
    passed = false,
    mine: string | null = null,
    held: string[] | null = null,
    holding: NodeJS.Timeout | undefined,
    returning: NodeJS.Timeout | undefined,
    again: NodeJS.Timeout | undefined,
    bounces: number[] = [];
  const release = () => {
    clearTimeout(holding);
    const keys = held ?? [];
    held = null;
    for (const key of keys) act.write(key);
  };
  return {
    input(text: string): string | null {
      if (report.test(text)) return text;
      if (listing && !stuck) return null;
      if (listing) passed = true;
      if (held) {
        held.push(text);
        return null;
      }
      lastLeft = leftKey.test(text);
      left = leaving.test(text) ? Date.now() : 0;
      if (lastLeft && !typed) {
        held = [];
        holding = setTimeout(release, claudeScreenTimes.hold).unref();
      } else if (!lastLeft) typed = !/[\r\x03\x04\x15]$/.test(text);
      return text;
    },
    output(text: string) {
      for (const [, title] of text.matchAll(titles)) {
        const list = agentList.test(title);
        if (list && !listing) {
          listing = true;
          passed = false;
          const clean = held !== null;
          clearTimeout(holding);
          held = null;
          const now = Date.now();
          if (act.background() && now - left < claudeScreenTimes.leave) {
            act.leave();
            continue;
          }
          bounces = bounces.filter((at) => at > now - claudeScreenTimes.window);
          stuck = bounces.length >= claudeScreenBounces;
          if (stuck) continue;
          bounces.push(now);
          if (clean) {
            act.write("\r");
            again = setInterval(
              () => act.write("\r"),
              claudeScreenTimes.again,
            ).unref();
          } else
            again = setTimeout(
              () => act.write("\x1b"),
              claudeScreenTimes.escape,
            ).unref();
          returning = setTimeout(() => {
            clearInterval(again);
            stuck = true;
          }, claudeScreenTimes.back).unref();
        } else if (!list && listing) {
          clearTimeout(returning);
          clearInterval(again);
          listing = stuck = typed = lastLeft = false;
          left = 0;
          if (passed && mine !== null && named(title) !== mine) act.stray();
        }
        if (!list) mine = named(title);
      }
    },
    close() {
      clearTimeout(holding);
      clearTimeout(returning);
      clearInterval(again);
      held = null;
    },
  };
}
