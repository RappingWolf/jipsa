import { fail, isPlainText, promptMaxLength } from "../contracts";

export function validatePromptText(value: unknown): asserts value is string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > promptMaxLength ||
    !isPlainText(value)
  )
    fail(
      `지시문은 1~${promptMaxLength.toLocaleString("en-US")}자여야 하며 터미널 제어문자를 포함할 수 없습니다`,
    );
}
