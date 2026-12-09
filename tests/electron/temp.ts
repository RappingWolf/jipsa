import { rmSync } from "node:fs";

export function removeTemp(dir: string) {
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
}
