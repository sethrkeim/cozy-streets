// Kenney iso building tiles: ground tile is 99x54 (≈ a 2:1 diamond footprint).
// Buildings (132x127) sit on a 99x54 footprint, extending upward and slightly
// over the sides. We anchor every sprite at (0.5, 1.0) — the bottom-center of
// its image — and position that anchor at the bottom point of the ground
// diamond for tile (tx, ty). This makes both ground and tall buildings line up
// without per-sprite offset tables.

// Canonical pixel-art iso tile size — true 2:1 ratio. Smaller than Kenney's
// 99x54, so more tiles fit on screen and the grid reads as "city" not "diorama."
export const TILE_W = 64;
export const TILE_H = 32;

export interface TileCoord {
  tx: number;
  ty: number;
}

// Returns the BOTTOM corner of the tile diamond — i.e., the screen point
// where a sprite with anchor (0.5, 1.0) should be positioned so its diamond
// footprint aligns with tile (tx, ty).
export function tileToScreen(tx: number, ty: number): { x: number; y: number } {
  return {
    x: (tx - ty) * (TILE_W / 2),
    y: (tx + ty) * (TILE_H / 2) + TILE_H,
  };
}

export function screenToTile(sx: number, sy: number): TileCoord {
  const u = sy / TILE_H + sx / TILE_W;
  const v = sy / TILE_H - sx / TILE_W;
  return { tx: Math.floor(u), ty: Math.floor(v) };
}

export function depthKey(tx: number, ty: number): number {
  return tx + ty;
}
