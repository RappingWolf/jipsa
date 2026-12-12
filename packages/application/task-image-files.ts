import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fail, imageMimeTypes } from "../contracts";
import { taskImageFile } from "../tasks";

export function taskImageFiles(dataDir: string) {
  const dir = join(dataDir, "task-images");
  return {
    name(ext: keyof typeof imageMimeTypes) {
      return randomUUID() + "." + ext;
    },
    save(name: string, bytes: Uint8Array) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(join(dir, name), bytes, { flag: "wx", mode: 0o600 });
    },
    remove(name: string) {
      rmSync(join(dir, name), { force: true });
    },
    url(name: unknown) {
      const [file, ext] =
        taskImageFile.exec(String(name)) ?? fail("사진을 찾을 수 없습니다");
      return (
        `data:${imageMimeTypes[ext as keyof typeof imageMimeTypes]};base64,` +
        readFileSync(join(dir, file)).toString("base64")
      );
    },
  };
}
