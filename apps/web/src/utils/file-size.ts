export function formatFileSize(bytes: number) {
  return bytes < 1024 ? bytes + " B" : bytes < 1024 ** 2
    ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1024 ** 2).toFixed(1) + " MB";
}
