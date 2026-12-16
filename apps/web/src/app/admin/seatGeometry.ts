import type { Point } from "../PlanMap";

export function turn(angle: number) {
  return ((angle + 540) % 360) - 180;
}

// Zero faces the stage above the map. Positive angles turn clockwise.
export function faceStage(seats: Point[]) {
  const xs = seats.map((p) => p.x);
  const center = (Math.min(...xs) + Math.max(...xs)) / 2;
  const stageY =
    Math.min(...seats.map((p) => p.y)) -
    Math.max(2, Math.max(...xs) - Math.min(...xs));
  return (p: Point) =>
    Math.round((Math.atan2(center - p.x, p.y - stageY) * 180) / Math.PI);
}

export function overlaps(plan: Point[]) {
  const occupied = new Set<number>();
  for (const { x, y } of plan) {
    const cell = y * 10000 + x;
    if (occupied.has(cell)) return true;
    occupied.add(cell);
  }
  return false;
}
