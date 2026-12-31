// 只认可本应用生成的图片/语音路径，兼容早期 /uploads 前缀。
export function imageName(url: unknown, coupleId: string, thumbnail = false) {
  if (typeof url !== "string") return null;
  const match = /^\/(?:api\/)?uploads\/([\w-]+)\/([\w-]+)(\.thumb)?\.webp$/.exec(url);
  if (!match || match[1] !== coupleId || Boolean(match[3]) !== thumbnail) return null;
  return match[2];
}

export function messageImage(text: string) {
  return /^\[图片\] (\/(?:api\/)?uploads\/[\w-]+\/[\w-]+\.webp)$/.exec(text)?.[1];
}

export function messageAudio(text: string): { url: string; duration: number } | null {
  const match = /^\[语音:(\d{1,3})\] (\/(?:api\/)?uploads\/[\w-]+\/[\w-]+\.(?:webm|m4a|mp4|ogg|mp3))$/.exec(text);
  if (!match) return null;
  return { duration: Math.max(1, Number(match[1])), url: match[2] };
}

export function audioFileName(url: unknown, coupleId: string): string | null {
  if (typeof url !== "string") return null;
  const match = /^\/(?:api\/)?uploads\/([\w-]+)\/([\w-]+\.(?:webm|m4a|mp4|ogg|mp3))$/.exec(url);
  if (!match || match[1] !== coupleId) return null;
  return match[2];
}

export function messagePreview(text: string, maxLen = 120): string {
  if (messageImage(text)) return "[图片]";
  const audio = messageAudio(text);
  if (audio) return `[语音 ${audio.duration}″]`;
  return text.replace(/\s+/g, " ").trim().slice(0, maxLen);
}
