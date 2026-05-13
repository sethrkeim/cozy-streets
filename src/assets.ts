import { Texture } from "pixi.js";
import { MANIFEST, type AssetDef } from "./manifest";
import { loadImageAsTransparent } from "./chromakey";
import { TILE_H } from "./iso";

export interface LoadedAsset {
  def: AssetDef;
  texture: Texture;
  // Keyed by sorted-side list (e.g. "sw", "se_sw"). World looks up by exact
  // key and falls back to single-side priority.
  variantTextures: Record<string, Texture>;
}

async function loadOne(file: string, def: AssetDef): Promise<Texture> {
  const canvas = await loadImageAsTransparent(file);
  fadeOutsideFootprint(canvas, def);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = "nearest";
  return texture;
}

export async function loadAssets(): Promise<Map<string, LoadedAsset>> {
  const entries = await Promise.all(
    MANIFEST.map(async (def) => {
      const texture = await loadOne(def.file, def);
      const variantTextures: Record<string, Texture> = {};
      if (def.variants) {
        const keys = Object.keys(def.variants);
        await Promise.all(
          keys.map(async (key) => {
            const file = def.variants![key];
            if (!file) return;
            variantTextures[key] = await loadOne(file, def);
          }),
        );
      }
      return [def.id, { def, texture, variantTextures }] as const;
    }),
  );
  return new Map(entries);
}

// Pixels OUTSIDE the iso footprint diamond — the part of the building image
// that visually overlaps screen space belonging to other tiles — fade to 85%
// alpha. Pixels INSIDE the diamond (drawing the building's own footprint
// area at ground level) stay 100% opaque. Ground tiles aren't faded.
//
// We assume the cropped canvas is sized so its width matches the footprint
// diamond's width and the diamond sits at the bottom of the canvas. Both
// hold by construction for the placeholders, and approximately for AI art.
function fadeOutsideFootprint(canvas: HTMLCanvasElement, def: AssetDef): void {
  if (def.layer !== "structure") return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const fpH = def.footprint.h * TILE_H;
  if (canvas.height <= fpH) return; // no "above footprint" region

  const fpW = canvas.width;
  const halfFpW = fpW / 2;
  const halfFpH = fpH / 2;
  const cx = canvas.width / 2 - 0.5;
  const cy = canvas.height - halfFpH - 0.5;

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      if (px[i + 3] === 0) continue;
      const dxN = Math.abs(x - cx) / halfFpW;
      const dyN = Math.abs(y - cy) / halfFpH;
      if (dxN + dyN > 1) {
        px[i + 3] = Math.round(px[i + 3] * 0.85);
      }
    }
  }
  ctx.putImageData(data, 0, 0);
}
