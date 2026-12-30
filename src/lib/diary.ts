import type { Diary } from "@prisma/client";
import { ApiError } from "./auth";
import { homeToday, isDateOnly } from "./calendar";

export function validateDiary(privacy: string, unlockAt: unknown, mood: number, unchangedDate = false) {
  if (!["public", "private", "capsule"].includes(privacy)) throw new ApiError(400, "日记权限无效");
  if (!Number.isInteger(mood) || mood < 1 || mood > 5) throw new ApiError(400, "心情分数无效");
  if (privacy === "capsule" && !unchangedDate && (!isDateOnly(unlockAt) || unlockAt <= homeToday())) {
    throw new ApiError(400, "请选择未来的解锁日期");
  }
}

export function visibleDiary(d: Diary, today = homeToday()) {
  const locked = d.privacy === "capsule" && isDateOnly(d.unlockAt) && d.unlockAt > today;
  return locked ? { ...d, locked, content: "", title: "", weather: null, mood: 0 } : { ...d, locked };
}
