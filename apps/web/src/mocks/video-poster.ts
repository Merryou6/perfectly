export function videoPoster(bytes: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<Blob>((resolve, reject) => {
    const player = document.createElement("video");
    const source = URL.createObjectURL(bytes);
    let finished = false;
    const finish = (value: Blob | Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      player.onloadeddata = null;
      player.onerror = null;
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(source);
      if (value instanceof Blob) resolve(value);
      else reject(value);
    };
    const abort = () => finish(signal.reason);
    const timer = setTimeout(() => finish(new Error("视频封面读取超时")), 5000);
    signal.addEventListener("abort", abort, { once: true });
    player.onerror = () => finish(new Error("无法读取视频封面"));
    player.onloadeddata = () => {
      try {
        const canvas = document.createElement("canvas");
        const ratio = Math.min(1, 640 / player.videoWidth);
        canvas.width = Math.round(player.videoWidth * ratio);
        canvas.height = Math.round(player.videoHeight * ratio);
        const context = canvas.getContext("2d");
        if (!context) {
          finish(new Error("无法生成视频封面"));
          return;
        }
        context.drawImage(player, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => finish(blob ?? new Error("无法生成视频封面")), "image/jpeg");
      } catch {
        finish(new Error("无法生成视频封面"));
      }
    };
    player.preload = "auto";
    player.muted = true;
    player.playsInline = true;
    player.src = source;
  });
}
