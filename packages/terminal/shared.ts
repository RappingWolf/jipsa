export const fileLocation = String.raw`(?::\d+(?::\d+)?|#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)`;
export function terminalLinkKey(
  event: Pick<MouseEvent, "metaKey" | "ctrlKey" | "altKey">,
) {
  return event.metaKey || event.ctrlKey || event.altKey;
}
export const defaultTerminalSize = { cols: 110, rows: 32 };
export const terminalSizeLimits = {
  min: { cols: 10, rows: 3 },
  max: { cols: 500, rows: 300 },
};
