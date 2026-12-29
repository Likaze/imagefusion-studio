// An optional one-way status channel. No native command execution from JS.
type DesktopState =
  | "busy"
  | "idle"
  | "dirty"
  | "clean"
  | "project-dirty"
  | "project-clean";
type Host = { postMessage: (message: DesktopState) => void };
export const desktop = (window as Window & { chrome?: { webview?: Host } })
  .chrome?.webview;
