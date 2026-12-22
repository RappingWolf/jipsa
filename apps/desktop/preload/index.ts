import { contextBridge, ipcRenderer, webUtils } from "electron";
contextBridge.exposeInMainWorld("jipsa", {
  language: ipcRenderer.sendSync("jipsa:language-now") as string,
  build: ipcRenderer.sendSync("jipsa:build-now") as string,
  confirm: (message: string) =>
    ipcRenderer.sendSync("jipsa:confirm", String(message)) as boolean,
  setLanguage: (language: string) =>
    ipcRenderer.invoke("jipsa:language", language),
  chooseWorkFiles: () => ipcRenderer.invoke("jipsa:work-files"),
  chooseDirectory: (path: string) =>
    ipcRenderer.invoke("jipsa:directory", path),
  bootstrap: () => ipcRenderer.invoke("jipsa:bootstrap"),
  forgetLastOpen: () => ipcRenderer.invoke("jipsa:forget-last-open"),
  onSessionsChanged: (changed: () => void) => {
    ipcRenderer.on("jipsa:sessions-changed", () => changed());
  },
  request: (build: string, action: string, data: unknown) =>
    ipcRenderer.invoke("jipsa:request", { build, action, data }),
  output: (sid: string, cursor: number) =>
    ipcRenderer.invoke("jipsa:output", sid, cursor),
  image: (sid: string, bytes: Uint8Array) =>
    ipcRenderer.invoke("jipsa:image", sid, bytes),
  capture: (sid: string, rect: object) =>
    ipcRenderer.invoke("jipsa:capture", sid, rect),
  filePaths: (files: File[]) =>
    files.map((file) => webUtils.getPathForFile(file)),
  openStepBoard: (sid: string, at?: number) =>
    ipcRenderer.invoke("jipsa:step-board-window", sid, at),
  onStepBoardSeek: (seek: (at: number) => void) => {
    ipcRenderer.on("jipsa:step-board-seek", (_event, at: number) => seek(at));
  },
  openDocumentWindow: (
    work: string,
    document: string,
    version: number,
    session?: string | null,
  ) =>
    ipcRenderer.invoke(
      "jipsa:document-window",
      work,
      document,
      version,
      session,
    ),
  insertInMain: (data: unknown) =>
    ipcRenderer.invoke("jipsa:insert-main", data),
  onInsert: (insert: (data: any) => void) => {
    ipcRenderer.on("jipsa:insert", (_event, data) => insert(data));
  },
  onMove: (move: (step: number) => void) => {
    ipcRenderer.on("jipsa:move", (_event, step: number) => move(step));
  },
  onLink: (open: (uri: string) => void) => {
    ipcRenderer.on("jipsa:link", (_event, uri: string) => open(uri));
  },
  open: (uri: string, session?: string, reveal?: boolean) =>
    ipcRenderer.invoke("jipsa:open", uri, session, reveal),
  linkTarget: (uri: string, session?: string, fragment?: string) =>
    ipcRenderer.invoke("jipsa:link-target", uri, session, fragment),
  refocus: () => ipcRenderer.invoke("jipsa:refocus"),
  comeForward: () => ipcRenderer.invoke("jipsa:come-forward"),
});
