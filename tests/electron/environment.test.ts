import { test } from "node:test";
import assert from "node:assert/strict";
import { interactiveEnvironment } from "../../packages/terminal/environment";
test("interactive PTY removes inherited color suppression but retains CLI configuration locations", () => {
  const source = {
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    CLICOLOR: "0",
    TERM: "dumb",
    COLORTERM: "",
    TERM_PROGRAM: "iTerm.app",
    TERM_PROGRAM_VERSION: "1",
    HOME: "/home/me",
    CODEX_HOME: "/home/me/custom",
    PATH: "/bin",
    ELECTRON_RUN_AS_NODE: "1",
    CODEX_THREAD_ID: "parent",
  };
  const env = interactiveEnvironment(source);
  assert.equal(env.NO_COLOR, undefined);
  assert.equal(env.FORCE_COLOR, undefined);
  assert.equal(env.CLICOLOR, "1");
  assert.equal(env.TERM, "xterm-256color");
  assert.equal(env.COLORTERM, "truecolor");
  assert.equal(env.TERM_PROGRAM, "Jipsa");
  assert.equal(env.CLAUDE_CODE_FORCE_SYNC_OUTPUT, "1");
  assert.equal(env.CODEX_HOME, source.CODEX_HOME);
  assert.equal(env.HOME, source.HOME);
  assert.equal(env.CODEX_THREAD_ID, undefined);
  assert.equal(source.NO_COLOR, "1");
});
test("interactive PTY drops the session markers of a launching Claude but keeps Claude configuration", () => {
  const markers = {
    CLAUDECODE: "1",
    CLAUDE_CODE_CHILD_SESSION: "1",
    CLAUDE_CODE_SESSION_ID: "parent",
    CLAUDE_CODE_SESSION_ATTENDED: "1",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    CLAUDE_CODE_EXECPATH: "/claude/versions/1",
    CLAUDE_CODE_MESSAGING_SOCKET: "/tmp/socket",
    CLAUDE_CODE_MESSAGING_TOKEN: "token",
    CLAUDE_PID: "1",
    CLAUDE_EFFORT: "max",
    AI_AGENT: "claude",
    TRACEPARENT: "00-trace-span-01",
  };
  const env = interactiveEnvironment({
    ...markers,
    CLAUDE_CONFIG_DIR: "/home/me/claude",
    CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1",
  });
  for (const key of Object.keys(markers))
    assert.equal(env[key], undefined, key);
  assert.equal(env.CLAUDE_CONFIG_DIR, "/home/me/claude");
  assert.equal(env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS, "1");
});
test("interactive PTY asks programs for plain web addresses even when Jipsa was opened from iTerm", () => {
  const env = interactiveEnvironment({
    LC_TERMINAL: "iTerm2",
    FORCE_HYPERLINK: "1",
  });
  assert.equal(env.FORCE_HYPERLINK, "0");
});
test("interactive PTY gets a UTF-8 language when Jipsa was opened without one, so Korean copied by the CLI stays Korean", () => {
  assert.match(interactiveEnvironment({ PATH: "/bin" }).LANG, /\.UTF-8$/);
  assert.equal(
    interactiveEnvironment({ LANG: "ko_KR.UTF-8" }).LANG,
    "ko_KR.UTF-8",
  );
});
test(
  "interactive PTY fills values the app did not inherit from the user's login shell, and the app's own values win",
  {
    skip: process.platform === "win32",
  },
  () => {
    const login = {
      JIPSA_LOGIN_ONLY: "login",
      HOME: "/login",
      SHLVL: "2",
      PWD: "/login",
    };
    const filled = interactiveEnvironment({}, login);
    assert.equal(filled.JIPSA_LOGIN_ONLY, "login");
    assert.equal(filled.HOME, "/login");
    assert.equal(filled.SHLVL, undefined);
    assert.equal(filled.PWD, undefined);
    assert.equal(interactiveEnvironment({ HOME: "/x" }, login).HOME, "/x");
    assert.equal(
      interactiveEnvironment({}, {}).HOME,
      require("node:os").homedir(),
    );
  },
);
