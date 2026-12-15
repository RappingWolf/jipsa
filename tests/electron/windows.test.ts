import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { within } from "./deadline";
import { removeTemp } from "./temp";

test("on Windows Jipsa finds CLIs installed by npm or the Codex installer, runs npm shims through node, opens PowerShell, gives the AI a jipsa.cmd for cmd.exe and a jipsa.ps1 that PowerShell may run, and starts Claude's session hook with cmd.exe so it runs without Git Bash", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-windows-")),
    platform = Object.getOwnPropertyDescriptor(process, "platform")!,
    saved = {
      PATH: process.env.PATH,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
    },
    fresh = () => {
      for (const key of Object.keys(require.cache))
        if (/packages[\\/](agents|platform|terminal)|work-command/.test(key))
          delete require.cache[key];
    };
  try {
    Object.defineProperty(process, "platform", { value: "win32" });
    fresh();
    const npm = join(dir, "npm"),
      shims = join(dir, "shims"),
      bin = join(dir, "bin");
    mkdirSync(npm);
    mkdirSync(shims);
    mkdirSync(bin);
    writeFileSync(join(shims, "node.cmd"), "");
    writeFileSync(
      join(npm, "codex.cmd"),
      '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n',
    );
    writeFileSync(join(bin, "node.exe"), "");
    writeFileSync(join(bin, "pwsh.exe"), "");
    process.env.APPDATA = dir;
    process.env.LOCALAPPDATA = dir;
    process.env.HOME = dir;
    process.env.USERPROFILE = dir;
    process.env.PATH = shims + delimiter + bin;
    const agents = require("../../packages/agents");
    const codex = agents.executable("codex");
    assert.equal(codex, join(npm, "codex.cmd"));
    assert.deepEqual(
      agents.launchCommand(codex, ["--no-alt-screen"]),
      [
        join(bin, "node.exe"),
        [
          join(npm, "node_modules\\@openai\\codex\\bin\\codex.js"),
          "--no-alt-screen",
        ],
      ],
      "node is run as node.exe even when a node.cmd comes first in PATH",
    );
    assert.deepEqual(agents.launchCommand("C:\\claude.exe", ["-c"]), [
      "C:\\claude.exe",
      ["-c"],
    ]);
    writeFileSync(
      join(npm, "claude.cmd"),
      '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n',
    );
    assert.deepEqual(
      agents.launchCommand(agents.executable("claude"), ["-c"]),
      [
        join(npm, "node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"),
        ["-c"],
      ],
      "an npm shim that points at a program, as Claude Code's does, runs that program itself, not through node",
    );
    const installed = join(dir, "Programs", "OpenAI", "Codex", "bin");
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, "codex.exe"), "");
    rmSync(join(npm, "codex.cmd"));
    assert.equal(agents.executable("codex"), join(installed, "codex.exe"));
    assert.equal(agents.executable("shell"), join(bin, "pwsh.exe"));
    assert.deepEqual(agents.launchArguments({ agent: "shell" }, false), [
      "-NoLogo",
    ]);
    const bridge = await agents.claudeBridge(
      "",
      () => undefined,
      (e: Error) => {
        throw e;
      },
    );
    try {
      const [hook] = JSON.parse(bridge.args[1]).hooks.SessionStart[0].hooks;
      assert.deepEqual(
        [hook.command, hook.args.slice(0, 2)],
        ["cmd.exe", ["/d", "/c"]],
      );
      assert.match(
        readFileSync(hook.args[2], "utf8"),
        /^@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n".+" ".+claude-hook\.js" "http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}"\r\n$/,
      );
    } finally {
      await bridge.close();
    }
    const {
      workCommandDirectory,
    } = require("../../apps/desktop/main/work-command");
    const commands = workCommandDirectory(
      "t",
      "w",
      join(dir, "work.db"),
      "cli.js",
      "Jipsa.exe",
      false,
      "s",
    );
    assert.equal(
      readFileSync(join(commands, "jipsa.cmd"), "utf8"),
      `@echo off\r\nsetlocal\r\nfor /f "tokens=2 delims=:." %%p in ('chcp') do set "JIPSA_CODEPAGE=%%p"\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\nset "JIPSA_SESSION=s"\r\n"Jipsa.exe" "cli.js" "${join(dir, "work.db")}" "w" %*\r\nset JIPSA_EXIT=%errorlevel%\r\nchcp %JIPSA_CODEPAGE% >nul\r\nexit /b %JIPSA_EXIT%\r\n`,
    );
    assert.equal(
      readFileSync(join(commands, "jipsa.ps1"), "utf8"),
      `\uFEFF$empty = if ($PSVersionTable.PSVersion -ge [version]'7.3') { '' } else { '""' }\r\n$node = $env:ELECTRON_RUN_AS_NODE\r\n$session = $env:JIPSA_SESSION\r\n$sent = $env:JIPSA_ARGV\r\n$encoding = [Console]::OutputEncoding\r\n$code = 1\r\n$env:ELECTRON_RUN_AS_NODE = '1'\r\n$env:JIPSA_SESSION = 's'\r\n$env:JIPSA_ARGV = ConvertTo-Json -Compress -InputObject @($args | ForEach-Object { [string]$_ })\r\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\r\ntry { & 'Jipsa.exe' 'cli.js' '${join(dir, "work.db")}' 'w' | ForEach-Object { $_ }; $code = $LASTEXITCODE } finally {\r\n  [Console]::OutputEncoding = $encoding\r\n  $env:ELECTRON_RUN_AS_NODE = $node\r\n  $env:JIPSA_SESSION = $session\r\n  $env:JIPSA_ARGV = $sent\r\n}\r\nexit $code\r\n`,
    );
    const unlinked = workCommandDirectory(
      "u",
      null,
      join(dir, "o'brien.db"),
      "cli.js",
      "Jipsa.exe",
      false,
    );
    assert.match(
      readFileSync(join(unlinked, "jipsa.ps1"), "utf8"),
      /& 'Jipsa\.exe' 'cli\.js' '[^\r]*o''brien\.db' \$empty \| ForEach-Object/,
    );
    assert.doesNotMatch(
      readFileSync(join(unlinked, "jipsa.ps1"), "utf8"),
      /JIPSA_SESSION = '/,
    );
    assert.equal(
      require("../../packages/terminal/environment").interactiveEnvironment({})
        .PSExecutionPolicyPreference,
      "RemoteSigned",
    );
    workCommandDirectory(
      "t",
      "w",
      join(dir, "work.db"),
      "cli.js",
      "Jipsa.exe",
      true,
      "s",
    );
    assert.match(
      readFileSync(join(commands, "jipsa.cmd"), "utf8"),
      /exit \/b 2/,
    );
    assert.match(
      readFileSync(join(commands, "jipsa.ps1"), "utf8"),
      /^\uFEFF\[Console\]::Error\.WriteLine\('.+'\)\r\nexit 2\r\n$/,
    );
  } finally {
    Object.defineProperty(process, "platform", platform);
    process.env.PATH = saved.PATH;
    if (saved.APPDATA === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = saved.APPDATA;
    if (saved.LOCALAPPDATA === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = saved.LOCALAPPDATA;
    if (saved.HOME === undefined) delete process.env.HOME;
    else process.env.HOME = saved.HOME;
    if (saved.USERPROFILE === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = saved.USERPROFILE;
    fresh();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("on Windows a CLI installed after Jipsa's own PATH was set is found through the PATH that Windows has registered now", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-windows-path-")),
    platform = Object.getOwnPropertyDescriptor(process, "platform")!,
    childProcess = require("node:child_process"),
    run = childProcess.execFileSync,
    saved = {
      PATH: process.env.PATH,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
    },
    fresh = () => {
      for (const key of Object.keys(require.cache))
        if (/packages[\\/](agents|platform|terminal)/.test(key))
          delete require.cache[key];
    };
  try {
    Object.defineProperty(process, "platform", { value: "win32" });
    fresh();
    const later = join(dir, "installed-later");
    mkdirSync(later);
    writeFileSync(join(later, "claude.exe"), "");
    process.env.APPDATA = dir;
    process.env.LOCALAPPDATA = dir;
    process.env.HOME = dir;
    process.env.USERPROFILE = dir;
    process.env.PATH = join(dir, "old");
    const asked: string[] = [];
    childProcess.execFileSync = (file: string, args: string[]) => {
      asked.push(file + " " + args.at(-1));
      return later + "\r\n";
    };
    const agents = require("../../packages/agents"),
      { toolPath } = require("../../packages/platform");
    assert.equal(agents.executable("claude"), join(later, "claude.exe"));
    assert.ok(
      /powershell\.exe .*'Path','User'.*'Path','Machine'/.test(asked[0]) &&
        asked.length === 1,
      "it asks Windows once for the user and machine PATH: " + asked,
    );
    assert.ok(
      toolPath().includes(later),
      "a conversation's PATH carries that folder too",
    );
    assert.throws(
      () => agents.executable("codex"),
      /codex CLI가 이 컴퓨터에 없습니다\. 터미널에서 아래 줄로 설치하고 Jipsa를 다시 여세요\.\npowershell -ExecutionPolicy ByPass -c "irm https:\/\/chatgpt\.com\/codex\/install\.ps1 \| iex"\n이미 설치했다면 터미널에서 'where.exe codex'.*PATH의 폴더 2곳$/,
    );
    const winget = join(dir, "Microsoft", "WinGet"),
      codexPackage = join(
        winget,
        "Packages",
        "OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe",
      );
    mkdirSync(codexPackage, { recursive: true });
    writeFileSync(join(codexPackage, "codex-x86_64-pc-windows-msvc.exe"), "");
    assert.equal(
      agents.executable("codex"),
      join(codexPackage, "codex-x86_64-pc-windows-msvc.exe"),
      "Codex from winget is found in its package folder under the name winget leaves it with when it cannot make a link",
    );
    rmSync(join(later, "claude.exe"));
    mkdirSync(join(winget, "Links"));
    writeFileSync(join(winget, "Links", "claude.exe"), "");
    assert.equal(
      agents.executable("claude"),
      join(winget, "Links", "claude.exe"),
      "Claude Code from winget is found through winget's Links folder",
    );
  } finally {
    childProcess.execFileSync = run;
    Object.defineProperty(process, "platform", platform);
    process.env.PATH = saved.PATH;
    if (saved.APPDATA === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = saved.APPDATA;
    if (saved.LOCALAPPDATA === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = saved.LOCALAPPDATA;
    if (saved.HOME === undefined) delete process.env.HOME;
    else process.env.HOME = saved.HOME;
    if (saved.USERPROFILE === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = saved.USERPROFILE;
    fresh();
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "on Windows a terminal runs a command with the node-pty build that npm installs",
  { timeout: 60000, skip: process.platform !== "win32" },
  async () => {
    const { TerminalSession } = require("../../packages/terminal");
    const env = Object.fromEntries(
      Object.entries(process.env).filter((e) => e[1] !== undefined),
    );
    const t = new TerminalSession(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/c", "echo jipsa-ready"],
      process.cwd(),
      env,
    );
    try {
      let text = "",
        cursor = 0;
      await within(
        (async () => {
          while (!/jipsa-ready/.test(text)) {
            const r = await t.output(cursor);
            cursor = r.cursor;
            text += Buffer.from(r.data, "base64").toString();
            if (r.exited) break;
          }
        })(),
        30000,
        "cmd.exe prints jipsa-ready",
      );
      assert.match(text, /jipsa-ready/);
    } finally {
      await t.stop();
    }
  },
);

test(
  "on Windows the jipsa launchers return the exit code and the output and hand every argument over unchanged, from PowerShell, cmd and Git Bash",
  { timeout: 180000, skip: process.platform !== "win32" },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "jipsa-launch-")),
      database = join(dir, "work.db");
    try {
      const { SqliteRepository } = require("../../packages/persistence");
      new SqliteRepository(database).close();
      const { jipsaCommands } = require("../../packages/platform");
      for (const [name, text] of jipsaCommands(
        [
          process.execPath,
          join(__dirname, "../../apps/cli/index.js"),
          database,
          "",
        ],
        "",
        false,
      ))
        writeFileSync(join(dir, name), text);
      const texts = [
          '그는 "안녕" 이라고 했다',
          "경로 C:\\dir\\",
          '{"a":1,"b":"c d"}',
          'a\\\\"b',
          '"',
          'say "hello world" now',
          'x" --name "backlog',
          "첫 줄\n둘째 줄",
          "%TEMP% 경로와 %USERNAME%",
          "it's 50% & <ok> | ^ ! $x `y`",
        ],
        literal = (value: string) => "'" + value.replaceAll("'", "''") + "'",
        launcher = literal(join(dir, "jipsa.ps1")),
        driver = join(dir, "driver.ps1");
      writeFileSync(
        driver,
        "\uFEFF" +
          [
            "try { [Console]::OutputEncoding = [Text.Encoding]::GetEncoding(949) } catch {}",
            "$texts = @(" + texts.map(literal).join(", ") + ")",
            "$saved = foreach ($text in $texts) { (& " +
              launcher +
              " memo add $text) -join '' }",
            "$failed = (& " + launcher + " task 9999) -join ''",
            "$code = $LASTEXITCODE",
            "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}",
            "ConvertTo-Json -Compress -InputObject @{ code = $code; failed = $failed; saved = @($saved) }",
          ].join("\r\n"),
      );
      for (const shell of ["powershell.exe", "pwsh.exe"]) {
        const run = spawnSync(
          shell,
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", driver],
          { encoding: "utf8" },
        );
        if (run.error && shell === "pwsh.exe") continue;
        const told = JSON.parse(run.stdout.trim().split(/\r?\n/).at(-1)!);
        assert.equal(told.code, 2, shell + " " + run.stderr);
        assert.match(told.failed, /"error"/, shell);
        assert.deepEqual(
          told.saved.map((line: string) => JSON.parse(line).content),
          texts,
          shell,
        );
      }
      const batch = (line: string) =>
        spawnSync(
          process.env.ComSpec ?? "cmd.exe",
          ["/d", "/s", "/c", '"' + line + '"'],
          { encoding: "utf8", windowsVerbatimArguments: true },
        );
      const failed = batch('"' + join(dir, "jipsa.cmd") + '" task 9999');
      assert.equal(failed.status, 2, failed.stderr);
      assert.match(failed.stdout, /"error"/);
      assert.doesNotMatch(
        batch(
          'chcp 949 >nul & "' +
            join(dir, "jipsa.cmd") +
            '" task 9999 >nul & chcp',
        ).stdout,
        /65001/,
      );
      const bash = [
        "C:\\Program Files\\Git\\bin\\bash.exe",
        "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
      ].find((file) => existsSync(file));
      if (bash) {
        const slash = "/help 와 /c/Users",
          made = spawnSync(
            bash,
            [join(dir, "jipsa").replaceAll("\\", "/"), "memo", "add", slash],
            { encoding: "utf8" },
          );
        assert.equal(JSON.parse(made.stdout).content, slash, made.stderr);
      }
    } finally {
      removeTemp(dir);
    }
  },
);

test(
  "on macOS a CLI outside the usual folders is found through the login shell's PATH, and a missing one says where Jipsa looked",
  { skip: process.platform === "win32" },
  () => {
    const path = process.env.PATH;
    try {
      process.env.PATH = "";
      const platform = require("../../packages/platform");
      const found = platform.findCommand("ls");
      assert.ok(found?.endsWith("/ls") && !found.startsWith(process.env.HOME));
      assert.throws(
        () => platform.missingCommand("no-such-cli", "install-line"),
        /\ninstall-line\n.*which no-such-cli.*찾아본 곳: [^,]*\/\.local\/bin, \/opt\/homebrew\/bin, \/usr\/local\/bin, PATH의 폴더 \d+곳$/,
      );
    } finally {
      process.env.PATH = path;
    }
  },
);
