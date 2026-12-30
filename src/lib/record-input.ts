import { ApiError } from "./auth";
import { isDateOnly } from "./calendar";
import { imageName } from "./media";

type Input = Record<string, unknown>;

export function requiredText(value: unknown, label: string, limit = 200) {
  if (typeof value !== "string" || !value.trim()) throw new ApiError(400, label + "不能为空");
  const text = value.trim();
  if (text.length > limit) throw new ApiError(400, label + "不能超过 " + limit + " 个字符");
  return text;
}

export function optionalText(value: unknown, limit = 2000) {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > limit) throw new ApiError(400, "内容过长或格式无效");
  return value.trim() || null;
}

export function wishFields(body: Input, coupleId: string) {
  const category = body.category ?? "experience";
  if (typeof category !== "string" || !["travel", "food", "experience", "life", "longterm"].includes(category)) {
    throw new ApiError(400, "无效的心愿分类");
  }
  const photo = optionalText(body.photo);
  if (photo && !imageName(photo, coupleId)) throw new ApiError(400, "图片路径无效");
  const dueDate = optionalText(body.dueDate, 10);
  if (dueDate && !isDateOnly(dueDate)) throw new ApiError(400, "心愿截止日期无效");
  return {
    text: requiredText(body.text, "心愿", 500),
    description: optionalText(body.description),
    category, photo, dueDate,
  };
}

export function placeFields(body: Input) {
  const type = body.type ?? "visited";
  if (type !== "visited" && type !== "wishlist") throw new ApiError(400, "地点类型无效");
  const visitDate = type === "visited" ? optionalText(body.visitDate) : null;
  if (visitDate && !isDateOnly(visitDate)) throw new ApiError(400, "到访日期无效");
  return {
    name: requiredText(body.name, "地点名称"), type, visitDate,
    notes: optionalText(body.notes), emoji: optionalText(body.emoji, 32),
  };
}

export function anniversaryFields(body: Input) {
  if (!isDateOnly(body.date)) throw new ApiError(400, "纪念日日期无效");
  if (body.repeat !== undefined && typeof body.repeat !== "boolean") throw new ApiError(400, "重复设置无效");
  return {
    name: requiredText(body.name, "纪念日名称"), date: body.date,
    repeat: body.repeat ?? true, emoji: optionalText(body.emoji, 32),
  };
}
