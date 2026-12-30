import { ApiError } from "./auth";
import { mkdir, writeFile, rm } from "fs/promises";
import path from "path";
import sharp from "sharp";
import { randomUUID } from "node:crypto";

const UPLOAD_DIR = process.env.UPLOAD_DIR || "./uploads";
const PUBLIC_PREFIX = "/api/uploads";

export type UploadResult = {
  url: string;
  thumbnail: string;
  width: number;
  height: number;
};

export async function saveImage(
  buffer: Buffer,
  coupleId: string,
  originalOwner?: string
): Promise<UploadResult> {
  const dir = path.join(UPLOAD_DIR, coupleId);
  await mkdir(dir, { recursive: true });

  const id = randomUUID();
  const filename = `${id}.webp`;
  const thumbName = `${id}.thumb.webp`;
  const filepath = path.join(dir, filename);
  const thumbpath = path.join(dir, thumbName);
  const originalPath = originalOwner ? path.join(dir, "originals", originalOwner, id + ".original") : undefined;

  // 主图：webp 压缩，最大 2000px，质量 85
  if (!buffer.length) throw new ApiError(400, "图片文件为空");
  const main = sharp(buffer, { limitInputPixels: 64000000 })
    .rotate()
    .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 });
  const mainBuf = await main.toBuffer({ resolveWithObject: true }).catch(() => {
    throw new ApiError(400, "图片无法读取，请检查格式或缩小图片后重试");
  });

  // 缩略图：500px，质量 75
  const thumb = await sharp(mainBuf.data)
    .resize({ width: 500, height: 500, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();
  try {
    await writeFile(filepath, mainBuf.data);
    await writeFile(thumbpath, thumb);
    if (originalPath) {
      await mkdir(path.dirname(originalPath), { recursive: true });
      await writeFile(originalPath, buffer);
    }
  } catch (error) {
    await Promise.allSettled([originalPath && rm(originalPath, { force: true }), rm(filepath, { force: true }), rm(thumbpath, { force: true })]);
    throw error;
  }

  return {
    url: `${PUBLIC_PREFIX}/${coupleId}/${filename}`,
    thumbnail: `${PUBLIC_PREFIX}/${coupleId}/${thumbName}`,
    width: mainBuf.info.width,
    height: mainBuf.info.height,
  };
}
