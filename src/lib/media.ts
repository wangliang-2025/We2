// 只认可本应用生成的图片路径，兼容早期 /uploads 前缀。
export function imageName(url: unknown, coupleId: string, thumbnail = false) {
  if (typeof url !== "string") return null;
  const match = /^\/(?:api\/)?uploads\/([\w-]+)\/([\w-]+)(\.thumb)?\.webp$/.exec(url);
  if (!match || match[1] !== coupleId || Boolean(match[3]) !== thumbnail) return null;
  return match[2];
}

export function messageImage(text: string) {
  return /^\[图片\] (\/(?:api\/)?uploads\/[\w-]+\/[\w-]+\.webp)$/.exec(text)?.[1];
}
