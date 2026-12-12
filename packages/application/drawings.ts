import { cliName, fail } from "../contracts";
import { drawingSendMax, drawingsMax } from "../documents";
import { WorkDocuments } from "./documents";
import { DocumentRepository, Repository } from "./ports";

export class DocumentDrawings {
  constructor(private repo: Repository & DocumentRepository) {}
  private key(work: string, document: string, version: number) {
    const d = new WorkDocuments(this.repo).read(work, document, version);
    return { work_id: work, document_id: d.document_id, version: d.version };
  }
  read(work: string, document: string, version: number) {
    const row = this.repo.rows(
      "document_drawings",
      this.key(work, document, version),
    )[0];
    return { shapes: row ? JSON.parse(row.shapes_json) : [] };
  }
  save(work: string, document: string, version: number, shapes: unknown) {
    if (!Array.isArray(shapes) || shapes.length > drawingsMax)
      fail(`그림은 ${drawingsMax}개까지 저장합니다`);
    const shapes_json = JSON.stringify(shapes);
    if (shapes_json.length > 2_000_000) fail("그림이 너무 큽니다");
    const key = this.key(work, document, version);
    this.repo.transaction(() => {
      this.repo.delete("document_drawings", key);
      if (shapes.length)
        this.repo.insert("document_drawings", {
          ...key,
          shapes_json,
          updated: Date.now() / 1000,
        });
    });
    return { shapes: shapes.length };
  }
  prompt(
    work: string,
    document: string,
    version: number,
    marks: unknown,
    language = "ko",
  ) {
    const d = new WorkDocuments(this.repo).read(work, document, version);
    if (!Array.isArray(marks) || !marks.length || marks.length > drawingSendMax)
      fail(`보낼 그림을 1~${drawingSendMax}개 고르세요`);
    const en = language === "en";
    const lines = marks.map((m) => {
      const n = Number(m?.n),
        line = Number(m?.line),
        image = typeof m?.image === "string" ? m.image : "",
        text = typeof m?.text === "string" ? m.text.trim() : "";
      if (!Number.isSafeInteger(n) || n < 1 || !image)
        fail("그림 번호와 이미지가 필요합니다");
      return `${n}.${line > 0 ? " L" + line : ""} ${image}${text ? "\n" + (en ? "Comment" : "적은 말") + ": " + text : ""}`;
    });
    return {
      title: en ? "Send drawings" : "그림 보내기",
      work_id: work,
      description: en
        ? "Each drawing is cropped from the document with its number."
        : "그림마다 문서에서 잘라 낸 이미지와 번호를 보냅니다.",
      prompt: [
        en
          ? `The user drew on document ${d.name} (${d.kind}, ID ${d.document_id}) v${d.version}. Each image below is a crop of that version with the numbered mark drawn on it. Open every image, read what is marked, and handle each number. Original: ${cliName} read ${d.document_id} ${d.version}`
          : `사용자가 문서 ${d.name} (${d.kind}, ID ${d.document_id}) v${d.version} 위에 그림으로 표시했습니다. 아래 이미지는 그 판에서 번호 붙은 표시 주변을 잘라 낸 것입니다. 이미지를 모두 열어 무엇을 가리키는지 읽고 번호마다 처리하세요. 원문: ${cliName} read ${d.document_id} ${d.version}`,
        lines.join("\n\n"),
        en
          ? `If you change the document, write it to a file and register it with ${cliName} save ${d.kind} FILE --document ${d.document_id}. Then report one line per number.`
          : `문서를 고치면 파일로 쓴 뒤 ${cliName} save ${d.kind} FILE --document ${d.document_id}로 등록하세요. 그 뒤 번호마다 한 줄씩 알리세요.`,
      ].join("\n\n"),
    };
  }
}
