import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  ChildProcess,
  execFileSync,
  spawn,
  spawnSync,
} from "node:child_process";
import { english, updateReady } from "../../packages/contracts";
import { SqliteRepository } from "../../packages/persistence";
import {
  pendingBuild,
  installer,
  windows,
  windowsBuilds,
} from "../../packages/platform";
import { createHash } from "node:crypto";
import {
  update,
  updateFailure,
  resumeUpdate,
} from "../../packages/application";
import { within } from "./deadline";
import { removeTemp } from "./temp";

const script = join(__dirname, "../../../install.sh"),
  wait = async (done: () => boolean, what: string) => {
    for (let i = 0; i < 600; i++) {
      try {
        if (done()) return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail(what);
  };
function world() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "jipsa-update-"))),
    apps = join(dir, "apps"),
    release = join(dir, "release"),
    bundle = (root: string, build: string) => {
      const app = join(root, "Jipsa.app/Contents");
      mkdirSync(join(app, "MacOS"), { recursive: true });
      writeFileSync(join(app, "build"), build);
      mkdirSync(join(app, "Resources/app"), { recursive: true });
      writeFileSync(
        join(app, "Resources/app/package.json"),
        JSON.stringify({ jipsaBuild: build }),
      );
      symlinkSync("/bin/sleep", join(app, "MacOS/Jipsa"));
    },
    publish = (build: string) => {
      rmSync(release, { recursive: true, force: true });
      mkdirSync(release, { recursive: true });
      rmSync(join(dir, "built"), { recursive: true, force: true });
      bundle(join(dir, "built"), build);
      execFileSync("/usr/bin/ditto", [
        "-c",
        "-k",
        "--keepParent",
        join(dir, "built/Jipsa.app"),
        join(release, "Jipsa-mac.zip"),
      ]);
      writeFileSync(
        join(release, "SHA256SUMS"),
        execFileSync("/usr/bin/shasum", ["-a", "256", "Jipsa-mac.zip"], {
          cwd: release,
        }),
      );
      writeFileSync(join(release, "Jipsa-build.txt"), build + "\n");
    },
    env = { ...process.env, JIPSA_APPS: apps, JIPSA_RELEASE: release },
    build = (name: string) =>
      existsSync(join(apps, name, "Contents/build"))
        ? readFileSync(join(apps, name, "Contents/build"), "utf8")
        : null;
  bundle(apps, "old");
  publish("new");
  return {
    dir,
    apps,
    release,
    env,
    publish,
    installed: () => build("Jipsa.app"),
    kept: () => build(".Jipsa.previous.app"),
    staged: () => build(basename(pendingBuild(env))),
    sh: (...args: string[]) =>
      spawnSync("/bin/sh", [script, ...args], { env, encoding: "utf8" }),
  };
}

test("checking for updates keeps the installed and waiting builds when the release is older or tied, even on the same day", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "jipsa-update-"))),
    env = {
      ...installer.env(),
      JIPSA_APPS: join(dir, "apps"),
      JIPSA_RELEASE: dir,
    },
    [shell, ...args] = installer.run(
      join(__dirname, "../../..", installer.name),
    ),
    prepare = (installed: string, latest: string) => {
      writeFileSync(join(dir, "Jipsa-build.txt"), latest + "\n");
      return spawnSync(shell, [...args, "prepare", installed], {
        env,
        encoding: "utf8",
      });
    },
    legacy = "2026.01.05-0000001",
    waiting = "2026.01.05.154001-0000002",
    older = "2026.01.05.154000-fffffff",
    manifest = windows
      ? join(windowsBuilds(env), "current")
      : join(pendingBuild(env), "Contents/Resources/app", "package.json");
  try {
    for (const [installed, latest] of [
      [legacy, "2026.01.05-fffffff"],
      [legacy, "2026.01.04.235959-fffffff"],
      [waiting, legacy],
      [waiting, older],
      [waiting, "2026.01.05.154001-fffffff"],
    ]) {
      const result = prepare(installed, latest);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), "latest");
    }
    mkdirSync(dirname(manifest), { recursive: true });
    const original = windows
      ? waiting
      : JSON.stringify({ jipsaBuild: waiting });
    writeFileSync(manifest, original);
    for (const latest of [older, waiting]) {
      const result = prepare(legacy, latest);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), "latest");
    }
    const invalid = prepare(legacy, "unknown");
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /Jipsa-build\.txt/);
    assert.equal(readFileSync(manifest, "utf8"), original);
  } finally {
    removeTemp(dir);
  }
});

test(
  "only a matching download can replace a waiting update with a later build from the same day",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world(),
      installed = "2026.01.05-0000001",
      first = "2026.01.05.154000-fffffff",
      later = "2026.01.05.154001-0000002";
    try {
      w.publish(first);
      assert.equal(w.sh("prepare", installed).stdout, "ready " + first + "\n");
      writeFileSync(join(w.release, "Jipsa-build.txt"), later + "\n");
      assert.notEqual(w.sh("prepare", installed).status, 0);
      assert.equal(w.staged(), first);
      w.publish(later);
      assert.equal(w.sh("prepare", installed).stdout, "ready " + later + "\n");
      assert.equal(w.staged(), later);
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "an update is downloaded and checked while Jipsa runs, and replaces the app only after it quits, keeping the version before",
  { skip: process.platform !== "darwin" },
  async () => {
    const w = world(),
      app = spawn(join(w.apps, "Jipsa.app/Contents/MacOS/Jipsa"), ["60"], {
        detached: true,
        stdio: "ignore",
      });
    let waiter: ChildProcess | undefined;
    try {
      const refused = w.sh();
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /^Quit Jipsa completely/);
      assert.deepEqual([w.installed(), w.staged()], ["old", null]);

      assert.equal(w.sh("prepare", "new").stdout, "latest\n");
      assert.equal(w.staged(), null);

      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
      assert.deepEqual([w.installed(), w.staged()], ["old", "new"]);

      waiter = spawn("/bin/sh", [script, "finish"], {
        env: w.env,
        stdio: "ignore",
      });
      const exited = waiter,
        finished = new Promise((resolve) => exited.once("exit", resolve));
      await new Promise((resolve) => setTimeout(resolve, 2500));
      assert.deepEqual(
        [w.installed(), w.staged(), waiter.exitCode],
        ["old", "new", null],
      );

      process.kill(-app.pid!);
      await wait(() => w.installed() === "new", "the app was not replaced");
      assert.equal(await within(finished, 10000, "the waiter exits"), 0);
      assert.deepEqual([w.kept(), w.staged()], ["old", null]);
    } finally {
      for (const child of [app, waiter])
        try {
          if (child?.pid) process.kill(child === app ? -child.pid : child.pid);
        } catch {}
      removeTemp(w.dir);
    }
  },
);

test(
  "installing with the install command drops builds left under a finish's claimed name, so a later start cannot install an older one over it",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world();
    try {
      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
      renameSync(pendingBuild(w.env), pendingBuild(w.env) + ".111");
      w.publish("newest");
      const unrelated = pendingBuild(w.env) + ".123.backup";
      mkdirSync(unrelated);
      assert.equal(w.sh().status, 0);
      assert.equal(w.installed(), "newest");
      assert.ok(
        existsSync(unrelated),
        "a similar name with a nonnumeric suffix is not an update",
      );
      rmSync(unrelated, { recursive: true });
      assert.deepEqual(
        readdirSync(w.apps).filter((name) => name.startsWith(".Jipsa.ready")),
        [],
      );
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "a new download retires abandoned claims before a normal finish can relaunch into an older build",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world();
    try {
      assert.equal(w.sh("prepare", "old").status, 0);
      const older = pendingBuild(w.env) + ".4242";
      renameSync(pendingBuild(w.env), older);
      w.publish("newest");
      assert.equal(w.sh("prepare", "old").stdout, "ready newest\n");
      assert.equal(w.sh("finish").status, 0);
      assert.equal(w.installed(), "newest");
      assert.equal(w.kept(), "old");
      assert.ok(
        !existsSync(older),
        "the next start has no older claim left to pick up",
      );
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "a conversation whose command line names the app does not hold the update after Jipsa quits",
  { skip: process.platform !== "darwin" },
  async () => {
    const w = world(),
      conversation = spawn(
        "/bin/sh",
        [
          "-c",
          "sleep 60; true",
          join(w.apps, "Jipsa.app/Contents/MacOS/Jipsa"),
        ],
        { stdio: "ignore" },
      );
    try {
      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
      const waiter = spawnSync("/bin/sh", [script, "finish"], {
        env: w.env,
        timeout: 5000,
      });
      assert.equal(waiter.status, 0);
      assert.deepEqual([w.installed(), w.kept()], ["new", "old"]);
    } finally {
      conversation.kill();
      removeTemp(w.dir);
    }
  },
);

test(
  "the update moves the running app aside before it deletes the older kept build, so an app opened during the delete is already the new one",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world(),
      shims = join(w.dir, "shims"),
      previous = join(w.apps, ".Jipsa.previous.app"),
      seen = join(w.dir, "seen");
    mkdirSync(join(previous, "Contents"), { recursive: true });
    writeFileSync(join(previous, "Contents/build"), "older");
    mkdirSync(shims);
    writeFileSync(
      join(shims, "rm"),
      `#!/bin/sh\nfor a; do [ "$a" = "${previous}" ] && cat "${w.apps}/Jipsa.app/Contents/build" > "${seen}"; done\nexec /bin/rm "$@"\n`,
      { mode: 0o755 },
    );
    try {
      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
      const waiter = spawnSync("/bin/sh", [script, "finish"], {
        env: { ...w.env, PATH: shims + ":" + process.env.PATH },
        timeout: 5000,
      });
      assert.equal(waiter.status, 0);
      assert.equal(readFileSync(seen, "utf8"), "new");
      assert.deepEqual(
        [w.installed(), w.kept(), w.staged()],
        ["new", "old", null],
      );
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "an install leaves the app alone when Jipsa started during the download, and puts the old app back when the last move fails",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world(),
      shims = join(w.dir, "shims"),
      started = join(w.dir, "app.pid"),
      run = () =>
        spawnSync("/bin/sh", [script], {
          env: { ...w.env, PATH: shims + ":" + process.env.PATH },
          encoding: "utf8",
        });
    mkdirSync(shims);
    try {
      writeFileSync(
        join(shims, "cp"),
        `#!/bin/sh\n[ -f "${started}" ] || { "${w.apps}/Jipsa.app/Contents/MacOS/Jipsa" 60 >/dev/null 2>&1 & echo $! > "${started}"; }\nexec /bin/cp "$@"\n`,
      );
      chmodSync(join(shims, "cp"), 0o755);
      const late = run();
      process.kill(Number(readFileSync(started, "utf8")));
      assert.equal(late.status, 1);
      assert.match(late.stderr, /^Quit Jipsa completely/);
      assert.equal(w.installed(), "old");

      rmSync(join(shims, "cp"));
      writeFileSync(
        join(shims, "mv"),
        `#!/bin/sh\ncase "$1" in *installing*) [ "$2" = "${w.apps}/Jipsa.app" ] && exit 1;; esac\nexec /bin/mv "$@"\n`,
      );
      chmodSync(join(shims, "mv"), 0o755);
      assert.equal(run().status, 1);
      assert.deepEqual([w.installed(), w.kept()], ["old", null]);
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "stopping before the final rename cannot publish a half-prepared update",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world(),
      shims = join(w.dir, "shims");
    try {
      mkdirSync(shims);
      writeFileSync(join(shims, "mv"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const stopped = spawnSync("/bin/sh", [script, "prepare", "old"], {
        env: { ...w.env, PATH: shims + ":" + process.env.PATH },
      });
      assert.deepEqual(
        [w.installed(), w.staged(), stopped.status],
        ["old", null, 1],
      );
      assert.equal(w.sh("finish").status, 0);
      assert.equal(w.installed(), "old");
      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "a download that does not match its checksum installs nothing",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world();
    try {
      writeFileSync(
        join(w.release, "SHA256SUMS"),
        "0".repeat(64) + "  Jipsa-mac.zip\n",
      );
      const broken = w.sh("prepare", "old");
      assert.equal(broken.status, 1);
      assert.match(broken.stderr, /does not match its SHA256SUMS checksum/);
      assert.deepEqual([w.installed(), w.staged()], ["old", null]);
      rmSync(w.release, { recursive: true });
      const missing = w.sh("prepare", "old");
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /^Could not download Jipsa-mac\.zip/);
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "jipsa update prepares the newest version and tells the AI to leave quitting to the person",
  { skip: process.platform !== "darwin" },
  async () => {
    const w = world(),
      db = join(w.dir, "work.db");
    new SqliteRepository(db).close();
    try {
      const out = spawnSync(
        process.execPath,
        [join(__dirname, "../../apps/cli/index.js"), db, "", "update"],
        { env: w.env, encoding: "utf8" },
      );
      const result = JSON.parse(out.stdout);
      assert.deepEqual([result.update, result.build], ["ready", "new"]);
      assert.ok(result.next.includes(english(updateReady)));
      assert.match(
        result.next,
        /Do not quit Jipsa or end the Jipsa process yourself/,
      );
      await wait(
        () => w.installed() === "new" && w.kept() === "old",
        "with no Jipsa running the prepared version was not installed",
      );
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "jipsa update that installs nothing leaves nothing in the temp folder, and says in English why the new version cannot be fetched",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world(),
      db = join(w.dir, "work.db"),
      temp = join(w.dir, "temp"),
      update = () =>
        JSON.parse(
          spawnSync(
            process.execPath,
            [join(__dirname, "../../apps/cli/index.js"), db, "", "update"],
            { env: { ...w.env, TMPDIR: temp }, encoding: "utf8" },
          ).stdout,
        );
    new SqliteRepository(db).close();
    mkdirSync(temp);
    try {
      writeFileSync(join(w.release, "Jipsa-build.txt"), "\n");
      assert.equal(update().update, "latest");
      assert.deepEqual(readdirSync(temp), []);
      rmSync(w.release, { recursive: true });
      const failed = update().error;
      assert.equal(failed.code, "UPDATE_FAILED");
      assert.match(failed.message, /Jipsa-mac\.zip/);
      assert.doesNotMatch(failed.message, /[가-힣]/);
      const shown = updateFailure(failed.message);
      assert.doesNotMatch(shown, /[A-Za-z]{4}/);
      assert.doesNotMatch(english(shown), /[가-힣]/);
      assert.deepEqual(readdirSync(temp), []);
    } finally {
      removeTemp(w.dir);
    }
  },
);
test(
  "a start picks up a waiting build left under a finish's claimed name, as after a restart or a start right after quitting, and installs it instead of opening the old build",
  { skip: process.platform !== "darwin" },
  async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "jipsa-update-"))),
      apps = join(dir, "apps"),
      root = join(dir, "root"),
      target = "Jipsa.app",
      build = (name: string, value: string) => {
        mkdirSync(join(apps, name), { recursive: true });
        writeFileSync(join(apps, name, "build"), value);
      };
    build(target, "old");
    build(basename(pendingBuild({ JIPSA_APPS: apps })) + ".4242", "new");
    mkdirSync(root);
    copyFileSync(
      join(__dirname, "../../..", installer.name),
      join(root, installer.name),
    );
    const start = (folder: string) =>
      spawnSync(
        process.execPath,
        [
          "-e",
          `process.stdout.write(String(require(${JSON.stringify(join(__dirname, "../../packages/application/update.js"))}).resumeUpdate(${JSON.stringify(root)})))`,
        ],
        {
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            JIPSA_APPS: folder,
          },
          encoding: "utf8",
        },
      );
    try {
      assert.equal(
        start(apps).stdout,
        "true",
        "the start hands over to the finish",
      );
      await wait(
        () => readFileSync(join(apps, target, "build"), "utf8") === "new",
        "the left waiting build was not installed",
      );
      assert.deepEqual(
        readdirSync(apps).filter((name) => name.startsWith(".Jipsa.ready")),
        [],
      );
      build(basename(pendingBuild({ JIPSA_APPS: apps })), "newer");
      build(basename(pendingBuild({ JIPSA_APPS: apps })) + ".111", "older");
      assert.equal(start(apps).stdout, "true");
      await wait(
        () => readFileSync(join(apps, target, "build"), "utf8") === "newer",
        "the waiting build was not installed",
      );
      assert.deepEqual(
        readdirSync(apps).filter((name) => name.startsWith(".Jipsa.ready")),
        [],
        "an older claimed build is dropped when a newer waiting build is installed, so a later start cannot install it over the newer one",
      );
      writeFileSync(
        join(apps, basename(pendingBuild({ JIPSA_APPS: apps })) + ".222"),
        "",
      );
      assert.equal(
        start(apps).stdout,
        "false",
        "a file under a claimed name is not taken for a waiting build, so the start opens the app instead of quitting for nothing",
      );
      build(basename(pendingBuild({ JIPSA_APPS: apps })) + ".333", "older");
      build(basename(pendingBuild({ JIPSA_APPS: apps })) + ".444", "oldest");
      assert.equal(
        start(apps).stdout,
        "failed",
        "a start cannot tell which abandoned build is newer from process IDs",
      );
      assert.equal(readFileSync(join(apps, target, "build"), "utf8"), "newer");
      writeFileSync(join(dir, "file"), "");
      const blocked = start(join(dir, "file"));
      assert.equal(
        blocked.status + " " + blocked.stdout,
        "0 false",
        "a folder of apps that cannot be listed does not stop the app from starting",
      );
    } finally {
      removeTemp(dir);
    }
  },
);

test(
  "only an explicit ready result with a staged directory schedules an update",
  { skip: process.platform !== "darwin" },
  () => {
    const root = mkdtempSync(join(tmpdir(), "jipsa-receipt-")),
      savedApps = process.env.JIPSA_APPS;
    process.env.JIPSA_APPS = root;
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ jipsaBuild: "old" }),
      );
      const rejected = (result: string) => {
        writeFileSync(join(root, installer.name), `echo '${result}'`);
        assert.throws(() => update(root), { code: "UPDATE_FAILED" }, result);
      };
      rejected("ready new");
      writeFileSync(pendingBuild(), "not a directory");
      rejected("ready new");
      assert.equal(resumeUpdate(root), false);
      rmSync(pendingBuild());
      mkdirSync(pendingBuild());
      rejected("skipped");
      rejected("");
    } finally {
      if (savedApps === undefined) delete process.env.JIPSA_APPS;
      else process.env.JIPSA_APPS = savedApps;
      removeTemp(root);
    }
  },
);

test(
  "a normal Mac relaunch uses the person's data and opens as an app even when the installer came from an isolated CLI",
  { skip: process.platform !== "darwin" },
  () => {
    const w = world();
    try {
      const home = w.dir,
        target = join(home, "Applications/Jipsa.app"),
        open = join(home, "open");
      symlinkSync(w.apps, dirname(target));
      writeFileSync(
        open,
        '#!/bin/sh\nprintf "%s\\n" "$1" "${JIPSA_DATA_DIR-unset}" "${ELECTRON_RUN_AS_NODE-unset}" > "$HOME/opened"\n',
        { mode: 0o755 },
      );
      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
      const shell = readFileSync(script, "utf8").replace(
        /^ +\/System\/.*\/lsregister .*$/m,
        "    :",
      );
      execFileSync("/bin/sh", ["-c", shell, script, "finish"], {
        env: {
          ...w.env,
          HOME: home,
          PATH: home + ":" + process.env.PATH,
          JIPSA_APPS: undefined,
          JIPSA_DATA_DIR: join(home, "test data"),
          ELECTRON_RUN_AS_NODE: "1",
        },
      });
      assert.equal(
        readFileSync(join(home, "opened"), "utf8"),
        target + "\nunset\nunset\n",
      );
      assert.deepEqual([w.installed(), w.kept()], ["new", "old"]);
    } finally {
      removeTemp(w.dir);
    }
  },
);

test("the Mac installer publishes the complete app at the exact location checked on startup", () => {
  const script = readFileSync(join(__dirname, "../../../install.sh"), "utf8"),
    apps = join(tmpdir(), "apps"),
    pending = pendingBuild({ JIPSA_APPS: apps });
  assert.equal(dirname(pending), apps);
  assert.equal(
    /^pending="\$apps\/([^"]+)"$/m.exec(script)?.[1],
    basename(pending),
  );
  assert.ok(script.includes('mv "$tmp/app/Jipsa.app" "$pending"'));
  assert.ok(
    script.includes('open "$target"'),
    "install.sh must reopen the new build after quitting",
  );
  assert.doesNotMatch(script, /ditto .*"\$pending"/);
});

test(
  "when the app cannot be replaced, the update finish reopens the current app, and that start waits again so the next quit installs it",
  { skip: process.platform !== "darwin" },
  async () => {
    const w = world(),
      home = w.dir,
      target = join(home, "Applications/Jipsa.app");
    const savedApps = process.env.JIPSA_APPS;
    try {
      symlinkSync(w.apps, dirname(target));
      writeFileSync(
        join(home, "open"),
        '#!/bin/sh\nprintf "%s\\n" "$1" > "$HOME/opened"\n',
        { mode: 0o755 },
      );
      assert.equal(w.sh("prepare", "old").stdout, "ready new\n");
      execFileSync("/usr/bin/chflags", ["uchg", join(w.apps, "Jipsa.app")]);
      const shell = readFileSync(script, "utf8").replace(
        /^ +\/System\/.*\/lsregister .*$/m,
        "    :",
      );
      const finish = spawnSync("/bin/sh", ["-c", shell, script, "finish"], {
        env: {
          ...w.env,
          HOME: home,
          PATH: home + ":" + process.env.PATH,
          JIPSA_APPS: undefined,
        },
      });
      assert.notEqual(finish.status, 0);
      assert.deepEqual([w.installed(), w.staged()], ["old", "new"]);
      assert.equal(
        readFileSync(join(home, "opened"), "utf8"),
        target + "\n",
        "the current app opens again instead of nothing",
      );
      rmSync(join(home, "opened"));
      const again = spawnSync("/bin/sh", ["-c", shell, script, "finish"], {
        env: {
          ...w.env,
          HOME: home,
          PATH: home + ":" + process.env.PATH,
          JIPSA_APPS: undefined,
        },
      });
      assert.notEqual(again.status, 0);
      assert.ok(
        !existsSync(join(home, "opened")),
        "a second failure in a row does not reopen the app, so the person can still quit while the folder stays locked",
      );
      process.env.JIPSA_APPS = w.apps;
      copyFileSync(script, join(w.dir, installer.name));
      execFileSync("/usr/bin/chflags", ["nouchg", join(w.apps, "Jipsa.app")]);
      assert.equal(resumeUpdate(w.dir), "failed");
      await wait(
        () =>
          w.installed() === "new" &&
          !existsSync(join(w.apps, ".Jipsa.update-failed")),
        "the start after a failed update waits again, so quitting once the app folder is free installs the waiting build",
      );
    } finally {
      if (savedApps === undefined) delete process.env.JIPSA_APPS;
      else process.env.JIPSA_APPS = savedApps;
      spawnSync("/usr/bin/chflags", ["nouchg", join(w.apps, "Jipsa.app")]);
      removeTemp(w.dir);
    }
  },
);

function windowsWorld() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "jipsa-update-"))),
    apps = join(dir, "apps"),
    release = join(dir, "release"),
    versions = windowsBuilds({ JIPSA_APPS: apps }),
    env = { ...installer.env(), JIPSA_APPS: apps, JIPSA_RELEASE: release },
    app = (folder: string, build: string) => {
      mkdirSync(join(folder, "resources/app"), { recursive: true });
      writeFileSync(
        join(folder, "resources/app/package.json"),
        JSON.stringify({ jipsaBuild: build }),
      );
      copyFileSync(
        join(process.env.SystemRoot ?? "C:\\Windows", "System32", "where.exe"),
        join(folder, "Jipsa.exe"),
      );
      writeFileSync(join(folder, "jipsa-launcher.exe"), "launcher " + build);
    };
  app(join(dir, "built"), "new");
  mkdirSync(release);
  const zipped = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "Compress-Archive -Path (Join-Path $env:BUILT '*') -DestinationPath $env:ZIP",
    ],
    {
      env: {
        ...process.env,
        BUILT: join(dir, "built"),
        ZIP: join(release, "Jipsa-windows.zip"),
      },
      encoding: "utf8",
    },
  );
  assert.equal(zipped.status, 0, zipped.stderr);
  writeFileSync(
    join(release, "SHA256SUMS"),
    createHash("sha256")
      .update(readFileSync(join(release, "Jipsa-windows.zip")))
      .digest("hex") + "  Jipsa-windows.zip\n",
  );
  writeFileSync(join(release, "Jipsa-build.txt"), "new\n");
  return {
    dir,
    apps,
    versions,
    env,
    app,
    run: (...args: string[]) =>
      spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          join(__dirname, "../../../install.ps1"),
          ...args,
        ],
        { env, encoding: "utf8" },
      ),
    call: (name: string, build: string) =>
      spawnSync(
        process.execPath,
        [
          "-e",
          `process.stdout.write(String(require(${JSON.stringify(join(__dirname, "../../packages/application/update.js"))}).${name}(${JSON.stringify(join(versions, build, "resources/app"))})))`,
        ],
        { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8" },
      ).stdout,
  };
}

test(
  "on Windows an update is unpacked next to the running build even while other programs hold the app folders, and the new build's start clears the rest",
  { skip: process.platform !== "win32" },
  async () => {
    const w = windowsWorld(),
      home = dirname(w.versions);
    w.app(join(w.versions, "old"), "old");
    writeFileSync(join(w.versions, "current"), "old");
    mkdirSync(join(home, "resources"));
    writeFileSync(join(home, "resources", "legacy"), "");
    mkdirSync(join(w.apps, ".Jipsa.previous"));
    const holders = [join(w.versions, "old"), home].map((cwd) =>
      spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
        cwd,
        stdio: "ignore",
      }),
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.equal(w.run("prepare", "new").stdout.trim(), "latest");
      const ready = w.run("prepare", "old");
      assert.equal(ready.stdout.trim(), "ready new", ready.stderr);
      assert.equal(readFileSync(join(w.versions, "current"), "utf8"), "new");
      assert.ok(existsSync(join(w.versions, "new", "Jipsa.exe")));
      assert.ok(
        existsSync(join(w.versions, "old", "Jipsa.exe")),
        "the running build is left in place",
      );
      assert.deepEqual(
        readdirSync(w.versions).filter((name) => name.startsWith(".")),
        [],
      );
      assert.equal(
        w.call("newerBuild", "old"),
        join(w.versions, "new", "Jipsa.exe"),
        "the old build hands over to the new one when it starts or quits",
      );
      assert.equal(w.call("newerBuild", "new"), "null");
      w.app(join(w.apps, "Downloads"), "zip");
      assert.equal(
        w.call("newerBuild", "../../Downloads"),
        "null",
        "a build opened by hand from elsewhere stays open",
      );
      assert.equal(w.call("resumeUpdate", "new"), "false");
      assert.equal(
        readFileSync(join(home, "Jipsa.exe"), "utf8"),
        "launcher new",
        "the launcher in front of the versions comes from the running build",
      );
      assert.ok(
        existsSync(join(w.versions, "old", "resources/app/package.json")),
        "a build still in use is left whole",
      );
      assert.ok(!existsSync(join(home, "resources")));
      assert.ok(!existsSync(join(w.apps, ".Jipsa.previous")));
      for (const holder of holders) holder.kill();
      await wait(() => {
        w.call("resumeUpdate", "new");
        return !existsSync(join(w.versions, "old"));
      }, "the old build is removed once nothing holds it");
      assert.ok(existsSync(join(w.versions, "new", "Jipsa.exe")));
    } finally {
      for (const holder of holders) holder.kill();
      removeTemp(w.dir);
    }
  },
);

test(
  "on Windows the install command sets up the launcher and the build even while an older Jipsa build runs",
  { skip: process.platform !== "win32" },
  () => {
    const w = windowsWorld(),
      home = dirname(w.versions);
    try {
      const installed = w.run();
      assert.equal(installed.status, 0, installed.stderr);
      assert.equal(
        readFileSync(join(home, "Jipsa.exe"), "utf8"),
        "launcher new",
      );
      assert.equal(readFileSync(join(w.versions, "current"), "utf8"), "new");
      assert.equal(w.run("prepare", "new").stdout.trim(), "latest");
      writeFileSync(join(w.dir, "release", "Jipsa-build.txt"), "newer\n");
      const wrong = w.run("prepare", "new");
      assert.notEqual(wrong.status, 0);
      assert.match(wrong.stderr, /not Jipsa build newer/);
      assert.equal(readFileSync(join(w.versions, "current"), "utf8"), "new");
    } finally {
      removeTemp(w.dir);
    }
  },
);

test(
  "on Windows jipsa update reports ready only when the new build is in place and named current",
  { skip: process.platform !== "win32" },
  () => {
    const root = mkdtempSync(join(tmpdir(), "jipsa-receipt-")),
      versions = windowsBuilds({ JIPSA_APPS: root }),
      savedApps = process.env.JIPSA_APPS;
    process.env.JIPSA_APPS = root;
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ jipsaBuild: "old" }),
      );
      writeFileSync(join(root, installer.name), "Write-Output 'ready new'");
      assert.throws(() => update(root), { code: "UPDATE_FAILED" });
      mkdirSync(join(versions, "new"), { recursive: true });
      writeFileSync(join(versions, "new", "Jipsa.exe"), "");
      assert.throws(() => update(root), { code: "UPDATE_FAILED" });
      writeFileSync(join(versions, "current"), "new");
      assert.equal(update(root).update, "ready");
      writeFileSync(join(root, installer.name), "Write-Output 'skipped'");
      assert.throws(() => update(root), { code: "UPDATE_FAILED" });
    } finally {
      if (savedApps === undefined) delete process.env.JIPSA_APPS;
      else process.env.JIPSA_APPS = savedApps;
      removeTemp(root);
    }
  },
);
