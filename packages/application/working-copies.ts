import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fail } from "../contracts";
import { DocumentRepository, DocumentVersion } from "./ports";

export class WorkingCopies {
  constructor(
    private repo: DocumentRepository,
    private root: string,
  ) {}
  path(doc: DocumentVersion) {
    return join(this.root, doc.work_id, doc.document_id, doc.name);
  }
  private content(file: string) {
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  }
  private unsaved(doc: DocumentVersion, content: string | null) {
    if (content === null) return false;
    const sha256 = createHash("sha256").update(content).digest("hex");
    return !this.repo
      .listDocuments(doc.work_id)
      .some((v) => v.document_id === doc.document_id && v.sha256 === sha256);
  }
  private replace(
    file: string,
    checked: string | null,
    write: (pending: string) => void,
  ) {
    const pending = `${file}.${process.pid}.pending`;
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      write(pending);
      if (this.content(file) !== checked) {
        unlinkSync(pending);
        return false;
      }
      try {
        renameSync(pending, file);
      } catch {
        copyFileSync(pending, file);
        unlinkSync(pending);
      }
      return true;
    } catch (error) {
      return fail(
        `작업본 자리에 파일을 쓸 수 없어 아무것도 바꾸지 않았습니다(${(error as NodeJS.ErrnoException).code}): ${file}. 이 경로에 쓸 수 있게 한 뒤 같은 명령을 다시 실행하세요`,
        "WORKING_COPY_FAILED",
      );
    }
  }
  checkout(doc: DocumentVersion) {
    const file = this.path(doc),
      checked = this.content(file);
    if (checked === doc.content) return { working_copy: file };
    if (
      this.unsaved(doc, checked) ||
      !this.replace(file, checked, (pending) =>
        writeFileSync(pending, doc.content, { mode: 0o600 }),
      )
    )
      return {
        working_copy: file,
        note: "The working copy has unsaved edits, so it was not overwritten. save the edits, or to discard them delete the file and read again",
      };
    return { working_copy: file };
  }
  settle(doc: DocumentVersion, source: string) {
    const from = realpathSync(source),
      file = this.path(doc);
    if (existsSync(file) && realpathSync(file) === from)
      return { working_copy: file };
    const checked = this.content(file);
    if (
      this.unsaved(doc, checked) ||
      !this.replace(file, checked, (pending) =>
        writeFileSync(pending, doc.content, { mode: 0o600 }),
      )
    )
      return {
        working_copy: from,
        note:
          "The working copy location has unsaved edits, so this file was not moved: " +
          file,
      };
    if (readFileSync(from, "utf8") !== doc.content)
      return {
        working_copy: file,
        note:
          "The original file changed again after saving, so it was not deleted. To keep that change too, save the original file again: " +
          from,
      };
    try {
      unlinkSync(from);
    } catch {
      return {
        working_copy: file,
        note: "Copied the saved file to the Jipsa working copy location. The original file could not be deleted and is still there. From now on edit working_copy",
      };
    }
    return {
      working_copy: file,
      note: "Moved the saved file to the Jipsa working copy location. From now on edit working_copy",
    };
  }
}
