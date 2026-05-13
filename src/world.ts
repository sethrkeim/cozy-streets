import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { TILE_H, TILE_W, tileToScreen } from "./iso";
import type { LoadedAsset } from "./assets";
import type { AssetDef, Layer, RoadSide } from "./manifest";

// Priority order when multiple sides have adjacent roads. SW/SE are the
// camera-facing walls, so sidewalks there read most strongly; NE/NW are
// behind the building so they're lower priority.
const ROAD_SIDE_PRIORITY: RoadSide[] = ["sw", "se", "ne", "nw"];

interface Placement {
  loaded: LoadedAsset;
  anchor: { tx: number; ty: number }; // NW corner of footprint
  sprite: Sprite;
}

export interface SerializedPlacement {
  assetId: string;
  tx: number;
  ty: number;
}

export interface SaveState {
  version: number;
  placements: SerializedPlacement[];
}

export const SAVE_VERSION = 1;

export class World {
  readonly root = new Container();
  private gridLayer = new Container();
  private spriteLayer = new Container();
  private highlight: Graphics;
  // anchorByCell[layer]["tx,ty"] = anchor key — points to the placement that
  // owns this cell. Lets us look up "what's on this tile" in one step, even
  // when the cell is the middle of a multi-tile building.
  private anchorByCell: Record<Layer, Map<string, string>> = {
    ground: new Map(),
    structure: new Map(),
  };
  private placements = new Map<string, Placement>(); // key = "layer:anchor.tx,anchor.ty"

  constructor(readonly size: number) {
    this.root.addChild(this.gridLayer);
    this.root.addChild(this.spriteLayer);
    this.spriteLayer.sortableChildren = true;

    this.drawGrass();
    this.drawGrid();
    this.highlight = new Graphics();
    this.root.addChild(this.highlight);
    this.highlight.visible = false;
  }

  private drawGrass(): void {
    // One big iso diamond spanning the whole playable area. Corners are at
    // continuous iso (0,0), (size,0), (size,size), (0,size). Drawn behind the
    // grid lines and sprites.
    const g = new Graphics();
    const n = this.size;
    g.moveTo(0, 0)
      .lineTo((n * TILE_W) / 2, (n * TILE_H) / 2)
      .lineTo(0, n * TILE_H)
      .lineTo(-(n * TILE_W) / 2, (n * TILE_H) / 2)
      .closePath()
      .fill({ color: 0x9ec672 });
    this.gridLayer.addChild(g);
  }

  private cellKey(tx: number, ty: number): string {
    return `${tx},${ty}`;
  }

  private placementKey(layer: Layer, tx: number, ty: number): string {
    return `${layer}:${tx},${ty}`;
  }

  inBounds(tx: number, ty: number, w = 1, h = 1): boolean {
    return tx >= 0 && ty >= 0 && tx + w <= this.size && ty + h <= this.size;
  }

  private drawGrid(): void {
    const g = new Graphics();
    for (let tx = 0; tx <= this.size; tx++) {
      const a = tileToScreen(tx, 0);
      const b = tileToScreen(tx, this.size);
      g.moveTo(a.x, a.y - TILE_H).lineTo(b.x, b.y - TILE_H);
    }
    for (let ty = 0; ty <= this.size; ty++) {
      const a = tileToScreen(0, ty);
      const b = tileToScreen(this.size, ty);
      g.moveTo(a.x, a.y - TILE_H).lineTo(b.x, b.y - TILE_H);
    }
    g.stroke({ color: 0xffffff, alpha: 0.25, width: 1 });
    this.gridLayer.addChild(g);
  }

  // Highlight is redrawn on every move so it can adapt to the currently
  // selected asset's footprint (1x1 road vs 2x2 building).
  showHighlight(tx: number, ty: number, w: number, h: number, valid: boolean): void {
    this.highlight.clear();
    if (!this.inBounds(tx, ty, w, h)) {
      this.highlight.visible = false;
      return;
    }
    const halfW = (w * TILE_W) / 2;
    const halfH = (h * TILE_H) / 2;
    // diamond centered at footprint center
    const center = footprintCenter(tx, ty, w, h);
    const color = valid ? 0xffffff : 0xff4444;
    this.highlight
      .moveTo(0, -halfH)
      .lineTo(halfW, 0)
      .lineTo(0, halfH)
      .lineTo(-halfW, 0)
      .closePath()
      .fill({ color, alpha: valid ? 0.18 : 0.28 })
      .stroke({ color, alpha: 0.8, width: 1.5 });
    this.highlight.position.set(center.x, center.y);
    this.highlight.visible = true;
  }

  hideHighlight(): void {
    this.highlight.visible = false;
  }

  canPlace(tx: number, ty: number, def: AssetDef): boolean {
    const { w, h } = def.footprint;
    if (!this.inBounds(tx, ty, w, h)) return false;
    // No overlap within the same layer.
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        if (this.anchorByCell[def.layer].has(this.cellKey(tx + dx, ty + dy))) return false;
      }
    }
    // Structures: forbid placing on top of a road, and require at least one
    // 4-neighbor cell of the footprint to contain a road.
    if (def.layer === "structure") {
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < h; dy++) {
          if (this.isRoadAt(tx + dx, ty + dy)) return false;
        }
      }
      if (!this.hasAdjacentRoad(tx, ty, w, h)) return false;
    }
    return true;
  }

  private isRoadAt(tx: number, ty: number): boolean {
    const pKey = this.anchorByCell.ground.get(this.cellKey(tx, ty));
    if (!pKey) return false;
    const placement = this.placements.get(pKey);
    return !!placement?.loaded.def.isRoad;
  }

  // Returns every side of the footprint that has an adjacent road, in
  // priority order. Empty array if none.
  private detectRoadSides(tx: number, ty: number, w: number, h: number): RoadSide[] {
    const found: RoadSide[] = [];
    // SW = cells south of footprint
    for (let i = 0; i < w; i++) {
      if (this.isRoadAt(tx + i, ty + h)) { found.push("sw"); break; }
    }
    // SE = cells east of footprint
    for (let i = 0; i < h; i++) {
      if (this.isRoadAt(tx + w, ty + i)) { found.push("se"); break; }
    }
    // NE = cells north of footprint
    for (let i = 0; i < w; i++) {
      if (this.isRoadAt(tx + i, ty - 1)) { found.push("ne"); break; }
    }
    // NW = cells west of footprint
    for (let i = 0; i < h; i++) {
      if (this.isRoadAt(tx - 1, ty + i)) { found.push("nw"); break; }
    }
    return found;
  }

  private textureFor(loaded: LoadedAsset, tx: number, ty: number): { texture: Texture } {
    const { def } = loaded;
    if (def.layer !== "structure") return { texture: loaded.texture };
    const sides = this.detectRoadSides(tx, ty, def.footprint.w, def.footprint.h);
    // Facade markers only live on visible walls (SW, SE). NE/NW roads
    // satisfy the placement rule but can't drive a visible variant.
    const visible = sides.filter((s) => s === "sw" || s === "se");
    if (visible.length === 0) return { texture: loaded.texture };
    const key = [...visible].sort().join("_");
    if (loaded.variantTextures[key]) return { texture: loaded.variantTextures[key] };
    // Single-side fall back in priority order.
    const visibleSet: Set<RoadSide> = new Set(visible);
    for (const side of ROAD_SIDE_PRIORITY) {
      if (visibleSet.has(side) && loaded.variantTextures[side]) {
        return { texture: loaded.variantTextures[side] };
      }
    }
    return { texture: loaded.texture };
  }

  private hasAdjacentRoad(tx: number, ty: number, w: number, h: number): boolean {
    // Walk the 4-neighbor perimeter of the footprint. Diagonals don't count
    // as adjacent — a building wants a road meeting one of its flat edges.
    for (let dx = 0; dx < w; dx++) {
      if (this.isRoadAt(tx + dx, ty - 1)) return true;
      if (this.isRoadAt(tx + dx, ty + h)) return true;
    }
    for (let dy = 0; dy < h; dy++) {
      if (this.isRoadAt(tx - 1, ty + dy)) return true;
      if (this.isRoadAt(tx + w, ty + dy)) return true;
    }
    return false;
  }

  place(tx: number, ty: number, loaded: LoadedAsset): boolean {
    const { def } = loaded;
    if (!this.canPlace(tx, ty, def)) return false;
    const { w, h } = def.footprint;

    const { texture } = this.textureFor(loaded, tx, ty);
    const sprite = new Sprite(texture);
    // Anchor logic:
    //  - Structures (buildings) anchor at the image bottom — their base
    //    touches the ground at the bottom of the painted content.
    //  - Ground tiles often include 3D depth (a brown "side" below the
    //    cobblestone diamond), so the image is taller than a true 2:1 iso
    //    diamond. Anchor at the bottom corner of the inscribed diamond so
    //    the top surface fills the grid cell and the depth extends below.
    const anchorY =
      def.layer === "ground"
        ? Math.min(1, texture.width / (2 * texture.height))
        : 1;
    sprite.anchor.set(0.5, anchorY);
    // Scale so the source image width fills exactly `w` tile widths. Most of
    // our generated art has the building's ground footprint spanning the full
    // image width, so this lines up the base with the highlighted cells.
    const scale = (w * TILE_W) / texture.width;
    sprite.scale.set(scale);

    // Anchor the sprite at the south corner of the footprint — i.e., the
    // bottom corner of the south-east tile. That corner is at
    // tileToScreen(tx + w - 1, ty + h - 1).
    const south = tileToScreen(tx + w - 1, ty + h - 1);
    sprite.position.set(south.x, south.y);

    // Depth-sort by the south anchor cell; structures draw above ground.
    sprite.zIndex = (tx + w - 1 + ty + h - 1) * 10 + (def.layer === "structure" ? 5 : 0);
    this.spriteLayer.addChild(sprite);

    const placement: Placement = { loaded, anchor: { tx, ty }, sprite };
    const pKey = this.placementKey(def.layer, tx, ty);
    this.placements.set(pKey, placement);
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        this.anchorByCell[def.layer].set(this.cellKey(tx + dx, ty + dy), pKey);
      }
    }
    // When the placed thing is a road, neighbouring buildings may want to
    // swap to a sidewalk variant.
    if (def.isRoad) this.refreshStructures();
    return true;
  }

  // Re-evaluates the variant for every placed structure and updates its
  // sprite texture if the appropriate side changed. Cheap to call: just one
  // hash lookup per structure + a 4-side scan per footprint.
  private refreshStructures(): void {
    for (const p of this.placements.values()) {
      if (p.loaded.def.layer !== "structure") continue;
      const { texture } = this.textureFor(p.loaded, p.anchor.tx, p.anchor.ty);
      if (p.sprite.texture !== texture) {
        p.sprite.texture = texture;
      }
    }
  }

  serialize(): SaveState {
    const placements: SerializedPlacement[] = [];
    for (const p of this.placements.values()) {
      placements.push({ assetId: p.loaded.def.id, tx: p.anchor.tx, ty: p.anchor.ty });
    }
    return { version: SAVE_VERSION, placements };
  }

  restore(state: SaveState, assets: Map<string, LoadedAsset>): void {
    this.clearAll();
    for (const p of state.placements) {
      const loaded = assets.get(p.assetId);
      if (!loaded) continue; // asset removed from manifest — skip silently
      this.place(p.tx, p.ty, loaded);
    }
  }

  clearAll(): void {
    for (const p of this.placements.values()) {
      this.spriteLayer.removeChild(p.sprite);
      p.sprite.destroy();
    }
    this.placements.clear();
    this.anchorByCell.ground.clear();
    this.anchorByCell.structure.clear();
  }

  // Erase the topmost placement at (tx, ty) — structure first, then ground.
  erase(tx: number, ty: number): void {
    for (const layer of ["structure", "ground"] as const) {
      const pKey = this.anchorByCell[layer].get(this.cellKey(tx, ty));
      if (!pKey) continue;
      const placement = this.placements.get(pKey);
      if (!placement) continue;
      const { w, h } = placement.loaded.def.footprint;
      const wasRoad = !!placement.loaded.def.isRoad;
      this.spriteLayer.removeChild(placement.sprite);
      placement.sprite.destroy();
      this.placements.delete(pKey);
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < h; dy++) {
          this.anchorByCell[layer].delete(this.cellKey(placement.anchor.tx + dx, placement.anchor.ty + dy));
        }
      }
      if (wasRoad) this.refreshStructures();
      return;
    }
  }
}

function footprintCenter(tx: number, ty: number, w: number, h: number): { x: number; y: number } {
  // The center of an NxM iso footprint is at the bottom-corner of the south
  // tile, minus half the footprint's screen height.
  const south = tileToScreen(tx + w - 1, ty + h - 1);
  return { x: south.x, y: south.y - (h * TILE_H) / 2 };
}
