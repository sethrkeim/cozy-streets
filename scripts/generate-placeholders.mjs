// Generates pixel-perfect placeholder assets that tile flush to the game's
// 64x32 iso grid. Pure JS using pngjs — no native deps. Run with:
//   npm run gen-assets
//
// Output: public/assets/placeholder/*.png
//
// Dimensions (kept in lockstep with src/iso.ts and src/manifest.ts):
//
//   1x1 ground tile: 64 x 32 px — diamond fills full bounds.
//
//   2x2 building (N stories): 128 x (64 + 32*N) px.
//     - Top 32*N px is the building walls
//     - Bottom 64 px is the footprint diamond's vertical span
//     - Roof diamond: 128 x 64, inscribed at the top
//     - 2 visible side walls (SE, SW) as iso parallelograms
//
// Anchor for every asset: image bottom-center — lands on the south corner of
// the footprint.

import { PNG } from "pngjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const COLORS = {
  residential: {
    outline: rgb(0x5c8f68), // sage green
    roof: rgb(0x7fb28b),
  },

  commercial: {
    outline: rgb(0x5a86b8), // dusty blue
    roof: rgb(0x7ea7d6),
  },

  industrial: {
    outline: rgb(0xb86f3c), // rust orange
    roof: rgb(0xd18a52),
  },
};

const SIDEWALK = rgb(0xcfcac2);
const SIDEWALK_EDGE = rgb(0xa39d95);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public/assets/placeholder");

const TILE_W = 64;
const TILE_H = 32;

// --- color helpers ---

function rgb(hex) {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function shade([r, g, b], factor) {
  const f = Math.max(0, Math.min(2, factor));
  const apply = (c) => Math.max(0, Math.min(255, Math.round(c * f)));
  return [apply(r), apply(g), apply(b)];
}

// --- canvas ---

function makeCanvas(w, h) {
  const data = Buffer.alloc(w * h * 4, 0); // start fully transparent
  return { w, h, data };
}

function setPixel(c, x, y, [r, g, b], a = 255) {
  if (x < 0 || x >= c.w || y < 0 || y >= c.h) return;
  const i = (y * c.w + x) * 4;
  c.data[i] = r;
  c.data[i + 1] = g;
  c.data[i + 2] = b;
  c.data[i + 3] = a;
}

function writePNG(canvas, file) {
  const png = new PNG({ width: canvas.w, height: canvas.h });
  png.data = canvas.data;
  writeFileSync(file, PNG.sync.write(png));
}

// --- shapes ---

// Fill a 2:1 iso diamond inscribed in the rect [x0, y0] to [x0+w-1, y0+h-1].
// Uses center-of-pixel sampling for fair edges. A point is inside the diamond
// when normalized Manhattan distance from center <= 1.
function fillDiamond(c, x0, y0, w, h, color) {
  const cx = x0 + w / 2 - 0.5;
  const cy = y0 + h / 2 - 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - (w / 2 - 0.5));
      const dy = Math.abs(y - (h / 2 - 0.5));
      if (dx / (w / 2) + dy / (h / 2) <= 1) {
        setPixel(c, x0 + x, y0 + y, color);
      }
    }
  }
  // silence unused var warning (cx/cy retained for clarity but unused since we
  // compute relative offsets above)
  void cx;
  void cy;
}

// Stroke the diamond outline (1px) — same iso shape, just the perimeter.
function strokeDiamond(c, x0, y0, w, h, color) {
  // Plot the 4 diagonal edges by walking each one pixel-by-pixel.
  const hw = w / 2;
  const hh = h / 2;
  // top to right
  for (let y = 0; y < hh; y++) {
    const x = Math.round((y * hw) / hh);
    setPixel(c, x0 + Math.floor(hw) + x, y0 + y, color);
    setPixel(c, x0 + Math.floor(hw) - 1 - x, y0 + y, color); // top to left
  }
  // right to bottom
  for (let y = 0; y < hh; y++) {
    const x = Math.round(((hh - y) * hw) / hh);
    setPixel(c, x0 + Math.floor(hw) + x, y0 + Math.floor(hh) + y, color);
    setPixel(c, x0 + Math.floor(hw) - 1 - x, y0 + Math.floor(hh) + y, color);
  }
}


function drawSouthWestSidewalk(c, x0, y0, w, h) {
  const halfH = h / 2;

  const depth = 8;

  for (let i = 0; i < depth; i++) {

    // follow SW diamond edge
    const y = y0 + halfH + i;

    // diamond edge moves right as it goes down
    const edgeX = x0 + i * 2;

    // sidewalk thickness inward
    const width = 16;

    for (let x = edgeX; x < edgeX + width; x++) {
      setPixel(c, x, y, SIDEWALK);
    }

    // curb edge
    setPixel(c, edgeX, y, SIDEWALK_EDGE);
  }
}

// --- generators ---

function makeGround(color, edgeColor) {
  const c = makeCanvas(TILE_W, TILE_H);
  fillDiamond(c, 0, 0, TILE_W, TILE_H, color);
  if (edgeColor) strokeDiamond(c, 0, 0, TILE_W, TILE_H, edgeColor);
  return c;
}

// 2x2 building with N stories. Visible parts: roof diamond (top), SE wall,
// SW wall. The footprint diamond at the bottom is occluded by the building
// from this angle and is not drawn.
function makeBuilding(stories, palette, opts = {}) {
  const insetX = opts.insetX ?? 0;
  const insetY = opts.insetY ?? 0;
  const W = TILE_W * 2;
  const fpH = TILE_H * 2;
  const wallH = stories * TILE_H;
  const H = fpH + wallH;

  const c = makeCanvas(W, H);

  if (opts.sidewalkSW) {
    drawSouthWestSidewalk(
      c,
      0,
      H - fpH,
      W,
      fpH,
    );
  }

  function fillRoof(x, y, w, h, color) {
    fillDiamond(c, x + insetX, y + insetY, w, h, color);
  }

  function strokeRoof(x, y, w, h, color) {
    strokeDiamond(c, x + insetX, y + insetY, w, h, color);
  }

  function px(x, y, color, a = 255) {
    setPixel(c, x + insetX, y + insetY, color, a);
  }

  const ROOF = palette.roof;
  const ROOF_DARK = shade(ROOF, 0.7);

  const WALL_SE = palette.wallSE;
  const WALL_SW = palette.wallSW ?? shade(WALL_SE, 0.82);

  const OUTLINE = palette.outline ?? shade(WALL_SE, 0.45);

  //
  // --- WALLS ---
  //

  for (let y = fpH / 2; y < H; y++) {
    let xLeftSE, xRightSE;

    if (y < fpH) {
      xLeftSE = W - 1 - 2 * (y - fpH / 2);
      xRightSE = W - 1;
    } else if (y < fpH / 2 + wallH) {
      xLeftSE = W / 2;
      xRightSE = W - 1;
    } else {
      xLeftSE = W / 2;
      xRightSE = W - 1 - 2 * (y - (fpH / 2 + wallH));
    }

    for (let x = xLeftSE; x <= xRightSE; x++) {

      let col = WALL_SE;

      // subtle texture
      if ((x + y) % 6 === 0) {
        col = shade(col, 0.92);
      }

      px(x, y, col);

      // windows
      /*
      if (
        y > fpH &&
        y < fpH + wallH - 4 &&
        x % 10 >= 2 &&
        x % 10 <= 4 &&
        y % 8 <= 2
      ) {
        setPixel(c, x, y, rgb(0xbfe6ff));
      }
        */
    }
  }

  //
  // --- SW WALL ---
  //

  for (let y = fpH / 2; y < H; y++) {
    let xLeftSW, xRightSW;

    if (y < fpH) {
      xLeftSW = 0;
      xRightSW = 2 * (y - fpH / 2);
    } else if (y < fpH / 2 + wallH) {
      xLeftSW = 0;
      xRightSW = W / 2 - 1;
    } else {
      xLeftSW = 2 * (y - (fpH / 2 + wallH));
      xRightSW = W / 2 - 1;
    }

    for (let x = xLeftSW; x <= xRightSW; x++) {

      let col = WALL_SW;

      // texture
      if ((x + y) % 7 === 0) {
        col = shade(col, 0.9);
      }

      px(x, y, col);

      // warm residential windows
      /*
      if (
        y > fpH &&
        y < fpH + wallH - 4 &&
        x % 10 >= 2 &&
        x % 10 <= 4 &&
        y % 8 <= 2
      ) {
        px(x, y, rgb(0xffe7a8));
      }
      */
    }
  }

  //
  // --- ROOF THICKNESS ---
  //

  fillRoof(0, 2, W, fpH, ROOF_DARK);

  //
  // --- MAIN ROOF ---
  //

  fillRoof(0, 0, W, fpH, ROOF);

  //
  // --- ROOF HIGHLIGHT ---
  //

  /*
  for (let x = W / 2; x < W - 8; x++) {
    px(x, fpH / 4, shade(ROOF, 1.2));
  }
  */

  //
  // --- WALL OUTLINES ---
  //

  for (let y = fpH / 2; y < H; y++) {
    let leftX, rightX;

    // same geometry as the walls themselves
    if (y < fpH) {
      leftX = 2 * (y - fpH / 2);
      rightX = W - 1 - 2 * (y - fpH / 2);
    } else if (y < fpH / 2 + wallH) {
      leftX = 0;
      rightX = W - 1;
    } else {
      leftX = 2 * (y - (fpH / 2 + wallH));
      rightX = W - 1 - 2 * (y - (fpH / 2 + wallH));
    }

    px(leftX, y, OUTLINE);
    px(rightX, y, OUTLINE);
  }

  // center seam
  for (let y = fpH - 1; y < H; y++) {
    px(c, W / 2 - 1, y, shade(OUTLINE, 0.8));
  }

  return c;
}

// --- spec ---

const ASSETS = [
  //
  // --- GROUND ---
  //

  {
    file: "road.png",
    build: () =>
      makeGround(
        rgb(0x66686b), // asphalt
        rgb(0x4a4d52), // dark edge
      ),
  },

  //
  // --- RESIDENTIAL ---
  //

  {
    file: "apartment.png",
    build: () =>
      makeBuilding(2, {
        // warm apartment walls
        wallSE: rgb(0xcfbeaa),

        // slightly cooler shadow side
        wallSW: rgb(0xb09e8b),

        // sage green residential roof
        roof: rgb(0x7fb28b),

        // darker roof underside
        roofEdge: rgb(0x486b52),

        // residential zone outline
        outline: rgb(0x5c8f68),
      }),
  },

  {
    file: "house.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xe8dcc8),
        wallSW: rgb(0xcfc2af),

        roof: rgb(0x8fbc8f),
        roofEdge: rgb(0x547454),

        outline: rgb(0x5c8f68),
      }),
  },

  //
  // --- COMMERCIAL ---
  //

  {
    file: "office.png",
    build: () =>
      makeBuilding(2, {
        // cool blue-gray glass
        wallSE: rgb(0xc9d7e8),
        wallSW: rgb(0xaebdce),

        // commercial blue roof
        roof: rgb(0x7ea7d6),
        roofEdge: rgb(0x4c6d94),

        // commercial outline
        outline: rgb(0x5a86b8),
      }),
  },

  {
    file: "restaurant.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xe8d5b0),
        wallSW: rgb(0xd1bf9b),

        // slightly warmer commercial roof
        roof: rgb(0x6f9fd1),
        roofEdge: rgb(0x45688c),

        outline: rgb(0x5a86b8),
      }),
  },

  {
    file: "shop.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xf0e6d2),
        wallSW: rgb(0xd8cfbc),

        roof: rgb(0x89b4e3),
        roofEdge: rgb(0x56779c),

        outline: rgb(0x5a86b8),
      }),
  },

  //
  // --- INDUSTRIAL ---
  //

  {
    file: "factory.png",
    build: () =>
      makeBuilding(2, {
        // industrial tan/concrete
        wallSE: rgb(0xb58c6a),
        wallSW: rgb(0x967255),

        // rust orange roof
        roof: rgb(0xd18a52),
        roofEdge: rgb(0x8a572f),

        // industrial outline
        outline: rgb(0xb86f3c),
      }),
  },

  {
    file: "warehouse.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xb7a08b),
        wallSW: rgb(0x97816d),

        roof: rgb(0xc97a45),
        roofEdge: rgb(0x7a4826),

        outline: rgb(0xb86f3c),
      }),
  },

  {
    file: "logistics.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xc2aa92),
        wallSW: rgb(0xa08872),

        roof: rgb(0xe09a61),
        roofEdge: rgb(0x925f35),

        outline: rgb(0xb86f3c),
      }),
  },

  {
    file: "apartment_road_s.png",
    build: () =>
      makeBuilding(
        2,
        {
          wallSE: rgb(0xcfbeaa),
          wallSW: rgb(0xb09e8b),
          roof: rgb(0x7fb28b),
          roofEdge: rgb(0x486b52),
          outline: rgb(0x5c8f68),
        },
        {
          sidewalkSW: true,
          insetX: 10,
          insetY: -5,
        }
      ),
  },
];

// --- main ---

mkdirSync(OUT_DIR, { recursive: true });
for (const asset of ASSETS) {
  const canvas = asset.build();
  const path = resolve(OUT_DIR, asset.file);
  writePNG(canvas, path);
  console.log(`  ${asset.file}  ${canvas.w}x${canvas.h}`);
}
console.log(`\nWrote ${ASSETS.length} placeholders to public/assets/placeholder/`);
