import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fail, isOneLine, webProtocols } from "../../../packages/contracts";
import { fileLocation } from "../../../packages/terminal";

const wslShare = (path: string) =>
  /^[\\/]{2}wsl(?:\.localhost|\$)[\\/][^\\/]+[\\/]/i
    .exec(path)?.[0]
    .replace(/\//g, "\\")
    .toLowerCase();
export function terminalLinkTarget(
  uri: string,
  cwd?: string,
  fragment?: string,
): { url: string } | { path: string; reveal: boolean } {
  const beside = (path: string) =>
    !!wslShare(path) && wslShare(path) === wslShare((cwd ?? "") + "\\");
  if (
    typeof uri !== "string" ||
    !uri ||
    !isOneLine(uri) ||
    (/^[\\/]{2}/.test(uri) && !beside(uri))
  )
    return fail("지원하지 않는 링크입니다");
  let path = uri;
  if (
    /^[a-z][a-z0-9+.-]*:/i.test(uri) &&
    !/^[a-z]:[\\/]/i.test(uri) &&
    (!/:\d+(?::\d+)?$/.test(uri) || uri.includes("://"))
  ) {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      return fail("올바른 링크를 사용하세요");
    }
    if (webProtocols.includes(url.protocol)) return { url: url.href };
    if (
      url.protocol !== "file:" ||
      (url.hostname &&
        url.hostname !== "localhost" &&
        !beside("//" + url.host + url.pathname))
    )
      return fail("지원하지 않는 링크입니다");
    path = fileURLToPath(url);
    if (url.hash) path += url.hash;
  }
  if (path.startsWith("~/")) path = resolve(homedir(), path.slice(2));
  if (!isAbsolute(path)) {
    if (!cwd || !isAbsolute(cwd))
      return fail("파일 링크를 연 대화의 작업 폴더가 필요합니다");
    path = resolve(cwd, path);
  }
  if (!existsSync(path))
    path = path.replace(new RegExp(fileLocation + "$"), "");
  if (!existsSync(path)) {
    if (fragment) return terminalLinkTarget(fragment, cwd);
    return fail("파일이나 폴더를 찾을 수 없습니다: " + path, "NOT_FOUND");
  }
  const stat = statSync(path);
  if (!stat.isFile() && !stat.isDirectory())
    return fail("파일이나 폴더가 아닙니다");
  return {
    path,
    reveal:
      stat.isDirectory() ||
      !/\.(png|jpe?g|webp|gif|pdf|md|txt|json|csv|svg)$/i.test(path),
  };
}
