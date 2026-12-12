import { join } from "node:path";

export function dataPaths(dataDir: string) {
  return {
    workingCopies: join(dataDir, "work"),
    attachments: join(dataDir, "attachments"),
    terminalCommands: join(dataDir, "document-cli", "terminals"),
    dailyPictureRequest: join(dataDir, "daily-picture.request"),
    dailyPicture: join(dataDir, "daily.png"),
  };
}
