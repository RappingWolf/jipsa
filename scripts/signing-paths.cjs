const { join } = require("node:path");
const { homedir } = require("node:os");
const folder = join(homedir(), ".jipsa", "signing");
module.exports = {
  folder,
  keychain: join(folder, "jipsa.keychain-db"),
  password: join(folder, "password"),
  certificate: join(folder, "jipsa-signing.pem"),
  identity: "Jipsa Local Code Signing",
};
