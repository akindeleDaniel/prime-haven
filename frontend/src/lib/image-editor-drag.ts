export const PREVIEW_WIDTH = 600;
export const PREVIEW_HEIGHT = 450;

export function imageDragDelta(previous: { x: number; y: number }, current: { x: number; y: number }, width: number, height: number) {
  return {
    x: (current.x - previous.x) * PREVIEW_WIDTH / width,
    y: (current.y - previous.y) * PREVIEW_HEIGHT / height,
  };
}
