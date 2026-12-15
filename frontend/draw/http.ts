import { HTTP_Backend } from "../config";
import type { Shape } from "./Game";

function isShape(value: unknown): value is Shape {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  const stroke = typeof s.color === "string" && Number.isFinite(s.lineWidth);
  switch (s.type) {
    case "rect":
      return stroke && [s.x, s.y, s.width, s.height].every(Number.isFinite);
    case "circle":
      return stroke && [s.centerX, s.centerY, s.radiusX, s.radiusY].every(Number.isFinite);
    case "pencil":
    case "eraser":
      return (s.type === "pencil" ? stroke : Number.isFinite(s.radius)) &&
        Array.isArray(s.points) && s.points.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y));
    default:
      return false;
  }
}

export async function getExistingShapes(roomId: string): Promise<Shape[]> {
  const response = await fetch(`${HTTP_Backend}/chats/${encodeURIComponent(roomId)}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Loading canvas failed (${response.status})`);
  const { messages } = await response.json();
  let shapes: Shape[] = [];
  // The API returns newest first. A move or erase replaces the whole canvas.
  for (const row of messages.reverse()) {
    try {
      const event = JSON.parse(row.message);
      if (event?.type === "update" && Array.isArray(event.shapes)) {
        shapes = event.shapes.filter(isShape);
      } else if (isShape(event?.shape)) {
        shapes.push(event.shape);
      }
    } catch {
      // Ignore non-drawing messages.
    }
  }
  return shapes;
}
