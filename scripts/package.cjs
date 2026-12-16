const {
  cpSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
} = require("node:fs");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");
const { keychain, password, identity } = require("./signing-paths.cjs");
process.chdir(join(__dirname, ".."));
(async () => {
  const stage = resolve("build/.electron-source");
  if (existsSync(stage)) rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  cpSync("dist", join(stage, "dist"), { recursive: true });
  for (const file of ["install.sh", "install.ps1", "LICENSE"])
    cpSync(file, join(stage, file));
  const source = JSON.parse(readFileSync("package.json", "utf8"));
  writeFileSync(
    join(stage, "package.json"),
    JSON.stringify({
      name: source.name,
      version: source.version,
      jipsaBuild:
        spawnSync(
          "git",
          [
            "log",
            "-1",
            "--format=%cd-%h",
            "--date=format-local:%Y.%m.%d.%H%M%S",
          ],
          { encoding: "utf8", env: { ...process.env, TZ: "UTC" } },
        ).stdout?.trim() || undefined,
      main: source.main,
      dependencies: source.dependencies,
    }),
  );
  const copied = new Set();
  const copy = (dep) => {
    if (copied.has(dep)) return;
    copied.add(dep);
    cpSync(join("node_modules", dep), join(stage, "node_modules", dep), {
      recursive: true,
    });
    const manifest = join("node_modules", dep, "package.json");
    for (const next of Object.keys(
      JSON.parse(readFileSync(manifest, "utf8")).dependencies ?? {},
    ))
      copy(next);
  };
  for (const dep of Object.keys(source.dependencies)) copy(dep);
  const { packager } = await import("@electron/packager");
  const platform = process.platform === "win32" ? "win32" : "darwin";
  const paths = await packager({
    dir: stage,
    name: "Jipsa",
    appBundleId: "com.jipsa",
    appCategoryType: "public.app-category.productivity",
    icon: resolve("apps/desktop/icon"),
    out: "build/.electron-stage",
    overwrite: true,
    platform,
    arch: process.arch,
    electronVersion: require("electron/package.json").version,
    asar: false,
    prune: false,
    ignore: [
      /\.map$/,
      /\/src\//,
      /\/tests?(\/|$)/,
      /\.test\.js$/,
      /\.d\.ts$/,
      /\/deps\//,
      new RegExp(
        "/node-pty/prebuilds/(?!" + platform + "-" + process.arch + "(/|$))",
      ),
      ...(platform === "win32" ? [] : [/\/node-pty\/third_party(\/|$)/]),
    ],
    extendInfo: { NSHighResolutionCapable: true },
  });
  if (process.platform === "win32") {
    for (const path of paths) {
      const launcher = spawnSync(
        join(
          process.env.WINDIR ?? "C:\\Windows",
          "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
        ),
        [
          "/nologo",
          "/target:winexe",
          "/out:" + join(path, "jipsa-launcher.exe"),
          "/win32icon:" + resolve("apps/desktop/icon.ico"),
          "/r:System.Windows.Forms.dll",
          resolve("apps/desktop/windows-launcher.cs"),
        ],
        { stdio: "inherit" },
      );
      if (launcher.status !== 0) process.exit(launcher.status ?? 1);
      console.log(join(path, "Jipsa.exe"));
    }
    return;
  }
  if (existsSync(password))
    spawnSync("/usr/bin/security", [
      "unlock-keychain",
      "-p",
      readFileSync(password, "utf8").trim(),
      keychain,
    ]);
  const trusted = existsSync(keychain)
    ? spawnSync(
        "/usr/bin/security",
        ["find-identity", "-v", "-p", "codesigning", keychain],
        { encoding: "utf8" },
      )
        .stdout.split("\n")
        .find((line) => line.includes(`"${identity}"`))
        ?.match(/[0-9A-F]{40}/)?.[0]
    : undefined;
  if (!trusted)
    console.log(
      "No local code-signing certificate found, so the build is ad hoc signed. Run `npm run signing` once to create one, so macOS keeps its privacy answers across rebuilds.",
    );
  for (const path of paths) {
    const signed = spawnSync(
      "/usr/bin/codesign",
      [
        "--force",
        "--deep",
        ...(trusted
          ? ["--keychain", keychain, "--sign", trusted]
          : ["--sign", "-"]),
        join(path, "Jipsa.app"),
      ],
      { stdio: "inherit" },
    );
    if (signed.status !== 0) process.exit(signed.status ?? 1);
    console.log(join(path, "Jipsa.app"));
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
