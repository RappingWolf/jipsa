import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  fail,
  imageFormatHint,
  imageMaxBytes,
  imageMimeTypes,
  imageType,
} from "../contracts";

const named = new RegExp(
  `^([0-9a-f-]{36})-\\d{13}-[0-9a-f]{8}\\.(${Object.keys(imageMimeTypes).join("|")})$`,
);
export function memoImages(dataDir: string) {
  const dir = join(dataDir, "memo-images"),
    all = () =>
      existsSync(dir)
        ? readdirSync(dir)
            .filter((name) => named.test(name))
            .sort()
        : [];
  const of = (id: string) => all().filter((name) => name.startsWith(id + "-"));
  const owned = (id: string, name: unknown) =>
    typeof name === "string" && named.exec(name)?.[1] === id
      ? name
      : fail("그림을 찾을 수 없습니다", "NOT_FOUND");
  return {
    byMemo() {
      const owners: Record<string, string[]> = {};
      for (const name of all())
        (owners[named.exec(name)![1]] ??= []).push(name);
      return owners;
    },
    add(id: string, bytes: unknown) {
      if (!(bytes instanceof Uint8Array) || bytes.length > imageMaxBytes)
        fail(`이미지는 ${imageMaxBytes / 1024 / 1024}MB 이내로 첨부하세요`);
      const data = Buffer.from(bytes),
        ext = imageType(data) ?? fail(imageFormatHint),
        name = `${id}-${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(join(dir, name), data, { flag: "wx", mode: 0o600 });
      return name;
    },
    remove(id: string, name: unknown) {
      rmSync(join(dir, owned(id, name)), { force: true });
    },
    clear(id: string) {
      for (const name of of(id)) rmSync(join(dir, name), { force: true });
    },
    url(name: unknown) {
      const [file, , ext] =
        (typeof name === "string" && named.exec(name)) ||
        fail("그림을 찾을 수 없습니다", "NOT_FOUND");
      return (
        `data:${imageMimeTypes[ext as keyof typeof imageMimeTypes]};base64,` +
        readFileSync(join(dir, file)).toString("base64")
      );
    },
  };
}
