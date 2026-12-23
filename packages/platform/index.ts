import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import {
  cliName,
  fail,
  launcherArgumentsVariable,
  sectionSeconds,
} from "../contracts";

export const windows = process.platform === "win32",
  mac = process.platform === "darwin";
let login: Record<string, string> | null = null;

export function loginEnvironment(): Record<string, string> {
  if (login) return login;
  login = {};
  if (windows) return login;
  try {
    const printed = execFileSync(
      userInfo().shell || "/bin/zsh",
      ["-ilc", 'printf "__JIPSA__"; /usr/bin/env -0'],
      { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] },
    );
    for (const entry of printed
      .slice(printed.indexOf("__JIPSA__") + 9)
      .split("\0")) {
      const split = entry.indexOf("=");
      if (split > 0) login[entry.slice(0, split)] = entry.slice(split + 1);
    }
  } catch {}
  return login;
}

const powershell = () =>
  join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
let registered: string | null = null;
function registeredPath(): string {
  if (registered !== null) return registered;
  registered = "";
  try {
    registered = execFileSync(
      powershell(),
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')",
      ],
      {
        encoding: "utf8",
        timeout: 5000,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
  } catch {}
  return registered;
}

function loginPath(): string[] {
  return (windows ? registeredPath() : (loginEnvironment().PATH ?? ""))
    .split(delimiter)
    .filter(Boolean);
}

function fixedPath() {
  if (!windows)
    return [
      join(homedir(), ".local", "bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ];
  const local = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"),
    winget = join(local, "Microsoft", "WinGet");
  return [
    join(homedir(), ".local", "bin"),
    join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "npm"),
    join(local, "Programs", "OpenAI", "Codex", "bin"),
    join(winget, "Links"),
    ...["Anthropic.ClaudeCode", "OpenAI.Codex"].map((id) =>
      join(winget, "Packages", id + "_Microsoft.Winget.Source_8wekyb3d8bbwe"),
    ),
  ];
}

export function toolPath(path = process.env.PATH ?? "") {
  return [
    ...fixedPath(),
    ...path.split(delimiter),
    ...((windows ? registered : login?.PATH) ?? "").split(delimiter),
  ].filter(Boolean);
}

export function findCommand(name: string, exe = false): string | null {
  const names = !windows
    ? [name]
    : exe
      ? [name + ".exe"]
      : [
          name + ".exe",
          name + ".cmd",
          name + "-x86_64-pc-windows-msvc.exe",
          name + "-aarch64-pc-windows-msvc.exe",
        ];
  const look = (dirs: string[]) => {
    for (const dir of dirs)
      for (const file of names)
        if (existsSync(join(dir, file))) return join(dir, file);
    return null;
  };
  return look(toolPath()) ?? look(loginPath());
}

export function loginShell(): [string, string[]] {
  if (!windows)
    return [userInfo().shell ?? fail("로그인 셸을 찾을 수 없습니다"), ["-l"]];
  return [findCommand("pwsh") ?? powershell(), ["-NoLogo"]];
}

export function launchCommand(
  file: string,
  args: string[],
): [string, string[]] {
  if (!windows || !/\.cmd$/i.test(file)) return [file, args];
  const script = [
    ...readFileSync(file, "utf8").matchAll(/"%~?dp0%?\\([^"]+)"/gi),
  ]
    .map((match) => match[1])
    .filter((path) => !/node\.exe$/i.test(path))
    .at(-1);
  if (!script) fail(file + "에서 실행할 스크립트를 찾을 수 없습니다");
  const target = join(dirname(file), script!);
  if (/\.exe$/i.test(target)) return [target, args];
  return [
    findCommand("node", true) ?? fail("node를 찾을 수 없습니다"),
    [target, ...args],
  ];
}

export function stopGroup(
  pid: number,
  signal: NodeJS.Signals,
  alone: () => void,
) {
  if (windows) return alone();
  try {
    process.kill(-pid, signal);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
  }
}

export function groupAlive(pid: number, exited: boolean) {
  if (windows) return !exited;
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw e;
  }
}

export interface CommandRun {
  out: string;
  failed: string | null;
}
const outputMax = 200000;
function shellCommand(command: string): [string, string[]] {
  return windows
    ? [
        powershell(),
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          "[Console]::OutputEncoding = [Text.Encoding]::UTF8\n" + command,
        ],
      ]
    : ["/bin/sh", ["-c", command]];
}
const slow = `${sectionSeconds}초 안에 끝나지 않아 멈췄습니다`;
const exited = (err: string, code: number | null = null) =>
  "명령이 실패했습니다: " +
  (err.trim().split(/\r?\n/)[0] || "exit " + code).slice(0, 200);
export function runCommandNow(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): CommandRun {
  const [file, args] = shellCommand(command),
    run = spawnSync(file, args, {
      cwd,
      env,
      encoding: "utf8",
      timeout: sectionSeconds * 1000,
      maxBuffer: outputMax,
      windowsHide: true,
    });
  return {
    out: run.stdout ?? "",
    failed:
      (run.error as NodeJS.ErrnoException)?.code === "ETIMEDOUT"
        ? slow
        : run.status === 0
          ? null
          : exited(run.stderr || run.error?.message || "", run.status),
  };
}
export function runCommand(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<CommandRun> {
  return new Promise((done) => {
    const [file, args] = shellCommand(command),
      child = spawn(file, args, {
        cwd,
        env,
        detached: !windows,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    let out = "",
      err = "";
    const end = (failed: string | null) => {
        clearTimeout(timer);
        done({ out, failed });
      },
      kill = (failed: string) => {
        if (child.pid && windows)
          spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
            windowsHide: true,
            stdio: "ignore",
          }).on("error", () => {});
        else if (child.pid) stopGroup(child.pid, "SIGKILL", () => {});
        end(failed);
      },
      timer = setTimeout(() => kill(slow), sectionSeconds * 1000);
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      out += text;
      if (out.length > outputMax) kill("명령의 결과가 너무 깁니다");
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      if (err.length < 2000) err += text;
    });
    child.on("error", (e) => end(exited(e.message)));
    child.on("close", (code) => end(code === 0 ? null : exited(err, code)));
  });
}

export function missingCommand(name: string, install: string): never {
  const fixed = fixedPath(),
    rest = new Set(
      [...toolPath(), ...loginPath()]
        .map((dir) => dir.replace(/[\\/]+\.?$/, ""))
        .filter((dir) => !fixed.includes(dir)),
    );
  return fail(
    `${name} CLI가 이 컴퓨터에 없습니다. 터미널에서 아래 줄로 설치하고 Jipsa를 다시 여세요.\n${install}\n` +
      `이미 설치했다면 터미널에서 '${windows ? "where.exe" : "which"} ${name}'로 나온 폴더가 PATH에 있는지 확인하세요. ` +
      `찾아본 곳: ${fixed.join(", ")}, PATH의 폴더 ${rest.size}곳`,
  );
}

const moved = `This terminal switched to a conversation of another Work. End this conversation normally and resume it in Jipsa to use ${cliName} commands again.`;
export function shellQuote(value: string) {
  return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}
export function nodeScriptCommand(run: string[]): {
  command: string;
  args?: string[];
  dir: string | null;
} {
  if (!windows)
    return {
      command:
        "exec /usr/bin/env ELECTRON_RUN_AS_NODE=1 " +
        run.map(shellQuote).join(" "),
      dir: null,
    };
  const dir = mkdtempSync(join(tmpdir(), "jipsa-launcher-")),
    launcher = join(dir, "launcher.cmd");
  writeFileSync(
    launcher,
    "@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n" +
      run.map((value) => '"' + value + '"').join(" ") +
      "\r\n",
  );
  return { command: "cmd.exe", args: ["/d", "/c", launcher], dir };
}
export function jipsaCommands(
  run: string[],
  session: string,
  contextChanged: boolean,
): [string, string][] {
  const shell = contextChanged
    ? `#!/bin/sh\nprintf '%s\\n' '${moved}' >&2\nexit 2\n`
    : "#!/bin/sh\nexec env ELECTRON_RUN_AS_NODE=1 " +
      (windows ? "MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' " : "") +
      (session ? "JIPSA_SESSION=" + shellQuote(session) + " " : "") +
      run.map(shellQuote).join(" ") +
      ' "$@"\n';
  if (!windows) return [[cliName, shell]];
  const utf8 =
      '@echo off\r\nsetlocal\r\nfor /f "tokens=2 delims=:." %%p in (\'chcp\') do set "JIPSA_CODEPAGE=%%p"\r\nchcp 65001 >nul\r\n',
    restored =
      "set JIPSA_EXIT=%errorlevel%\r\nchcp %JIPSA_CODEPAGE% >nul\r\nexit /b %JIPSA_EXIT%\r\n";
  const batch = contextChanged
    ? `${utf8}echo ${moved} 1>&2\r\nchcp %JIPSA_CODEPAGE% >nul\r\nexit /b 2\r\n`
    : utf8 +
      "set ELECTRON_RUN_AS_NODE=1\r\n" +
      (session ? 'set "JIPSA_SESSION=' + session + '"\r\n' : "") +
      run.map((value) => '"' + value + '"').join(" ") +
      " %*\r\n" +
      restored;
  const literal = (value: string) =>
    value ? "'" + value.replaceAll("'", "''") + "'" : "$empty";
  const powershell = contextChanged
    ? `\uFEFF[Console]::Error.WriteLine(${literal(moved)})\r\nexit 2\r\n`
    : "\uFEFF$empty = if ($PSVersionTable.PSVersion -ge [version]'7.3') { '' } else { '\"\"' }\r\n" +
      "$node = $env:ELECTRON_RUN_AS_NODE\r\n$session = $env:JIPSA_SESSION\r\n$sent = $env:" +
      launcherArgumentsVariable +
      "\r\n$encoding = [Console]::OutputEncoding\r\n$code = 1\r\n" +
      "$env:ELECTRON_RUN_AS_NODE = '1'\r\n" +
      (session ? "$env:JIPSA_SESSION = " + literal(session) + "\r\n" : "") +
      "$env:" +
      launcherArgumentsVariable +
      " = ConvertTo-Json -Compress -InputObject @($args | ForEach-Object { [string]$_ })\r\n" +
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8\r\n" +
      "try { & " +
      run.map(literal).join(" ") +
      " | ForEach-Object { $_ }; $code = $LASTEXITCODE } finally {\r\n  [Console]::OutputEncoding = $encoding\r\n  $env:ELECTRON_RUN_AS_NODE = $node\r\n  $env:JIPSA_SESSION = $session\r\n  $env:" +
      launcherArgumentsVariable +
      " = $sent\r\n}\r\nexit $code\r\n";
  return [
    [cliName, shell],
    [cliName + ".cmd", batch],
    [cliName + ".ps1", powershell],
  ];
}
const installerShell = [
  "powershell.exe",
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-WindowStyle",
  "Hidden",
];
export const installer = windows
  ? {
      name: "install.ps1",
      run: (script: string) => [...installerShell, "-File", script],
      env: () =>
        Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => key.toLowerCase() !== "psmodulepath",
          ),
        ),
    }
  : {
      name: "install.sh",
      run: (script: string) => ["/bin/sh", script],
      env: () => process.env,
    };
export function pendingBuild(env: NodeJS.ProcessEnv = process.env) {
  return join(
    env.JIPSA_APPS || join(homedir(), "Applications"),
    ".Jipsa.ready.app",
  );
}
export function windowsBuilds(env: NodeJS.ProcessEnv = process.env) {
  return join(
    env.JIPSA_APPS || join(env.LOCALAPPDATA ?? "", "Programs"),
    "Jipsa",
    "versions",
  );
}
export function claimedBuilds(pending: string) {
  const apps = dirname(pending),
    name = basename(pending);
  return readdirSync(apps, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name.startsWith(name) &&
        /^\.\d+$/.test(entry.name.slice(name.length)),
    )
    .map((entry) => join(apps, entry.name));
}
