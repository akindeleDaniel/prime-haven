export function shouldCloseDrawerSwipe(horizontal: number, vertical: number, width: number) {
  return horizontal <= -Math.max(70, width * 0.22)
    && Math.abs(horizontal) > Math.abs(vertical) * 1.4;
}
