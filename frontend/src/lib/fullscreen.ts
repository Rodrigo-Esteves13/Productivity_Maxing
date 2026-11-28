// Full screen (focus mode). Must be requested inside a click; if the
// browser refuses, focus mode still works, just inside the window.
export function enterFullscreen(): void {
  void document.documentElement.requestFullscreen?.().catch(() => {});
}

export function exitFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
}
