const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { randomBytes } = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const {
  folder,
  keychain,
  password,
  certificate,
  identity,
} = require("./signing-paths.cjs");
if (!existsSync(keychain)) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const secret = randomBytes(24).toString("hex");
  writeFileSync(password, secret, { mode: 0o600 });
  const work = mkdtempSync(join(tmpdir(), "jipsa-signing-"));
  try {
    const config = join(work, "certificate.cnf"),
      key = join(work, "key.pem"),
      bundle = join(work, "identity.p12"),
      transfer = randomBytes(16).toString("hex");
    writeFileSync(
      config,
      `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=${identity}\n[ext]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n`,
    );
    execFileSync(
      "/usr/bin/openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "3650",
        "-config",
        config,
        "-keyout",
        key,
        "-out",
        certificate,
      ],
      { stdio: "ignore" },
    );
    execFileSync("/usr/bin/openssl", [
      "pkcs12",
      "-export",
      "-inkey",
      key,
      "-in",
      certificate,
      "-out",
      bundle,
      "-passout",
      "pass:" + transfer,
    ]);
    execFileSync("/usr/bin/security", [
      "create-keychain",
      "-p",
      secret,
      keychain,
    ]);
    execFileSync("/usr/bin/security", ["set-keychain-settings", keychain]);
    execFileSync(
      "/usr/bin/security",
      [
        "import",
        bundle,
        "-k",
        keychain,
        "-P",
        transfer,
        "-T",
        "/usr/bin/codesign",
      ],
      { stdio: "ignore" },
    );
    execFileSync(
      "/usr/bin/security",
      [
        "set-key-partition-list",
        "-S",
        "apple-tool:,apple:",
        "-s",
        "-k",
        secret,
        keychain,
      ],
      { stdio: "ignore" },
    );
  } catch (error) {
    if (existsSync(keychain))
      spawnSync("/usr/bin/security", ["delete-keychain", keychain]);
    rmSync(keychain, { force: true });
    rmSync(password, { force: true });
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
const listed = execFileSync(
  "/usr/bin/security",
  ["list-keychains", "-d", "user"],
  { encoding: "utf8" },
)
  .split("\n")
  .map((line) => line.trim().replace(/^"|"$/g, ""))
  .filter(Boolean);
if (!listed.includes(keychain))
  execFileSync("/usr/bin/security", [
    "list-keychains",
    "-d",
    "user",
    "-s",
    ...listed,
    keychain,
  ]);
console.log(
  `Signing certificate: ${keychain}\nTo make this Mac trust the certificate, run this command once (it asks for your Mac account password).\nsecurity add-trusted-cert -r trustRoot -p codeSign -k ${keychain} ${certificate}`,
);
