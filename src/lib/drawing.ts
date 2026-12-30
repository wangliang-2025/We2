export type Stroke = {
  x1: number; y1: number; x2: number; y2: number;
  width: number; height: number;
  erasing: boolean; color: string; size: number;
};
export type DrawAction = Stroke | { clear: true };

export function isDrawAction(value: unknown): value is DrawAction {
  if (!value || typeof value !== "object") return false;
  if ("clear" in value) return value.clear === true && Object.keys(value).length === 1;
  const s = value as Stroke;
  return [s.x1, s.y1, s.x2, s.y2, s.width, s.height, s.size].every(Number.isFinite)
    && s.width > 0 && s.height > 0 && s.size >= 1 && s.size <= 20
    && typeof s.erasing === "boolean" && typeof s.color === "string" && /^#[0-9a-f]{6}$/i.test(s.color);
}
