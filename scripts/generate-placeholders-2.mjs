// Generates cozy isometric placeholder assets.
//
// Run with:
//   npm run gen-assets
//
// Requires:
//   npm install pngjs
//
// Outputs:
//   public/assets/placeholder/*.png

import { PNG } from "pngjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public/assets/placeholder");

const TILE_W = 64;
const TILE_H = 32;

const PAD = 16;

// ---------------------------------------------------
// COLORS
// ---------------------------------------------------

function rgb(hex) {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function shade([r, g, b], factor) {
  const apply = (c) =>
    Math.max(0, Math.min(255, Math.round(c * factor)));

  return [apply(r), apply(g), apply(b)];
}

const SIDEWALK = rgb(0xcfcac2);
const SIDEWALK_EDGE = rgb(0x9f9991);

// ---------------------------------------------------
// CANVAS
// ---------------------------------------------------

function makeCanvas(w, h) {
  return {
    w,
    h,
    data: Buffer.alloc(w * h * 4, 0),
  };
}

function setPixel(c, x, y, color, a = 255) {
  if (!Array.isArray(color)) {
    throw new Error(`Invalid color: ${color}`);
  }

  x = Math.round(x);
  y = Math.round(y);

  if (x < 0 || y < 0 || x >= c.w || y >= c.h) {
    return;
  }

  const [r, g, b] = color;

  const i = (y * c.w + x) * 4;

  c.data[i] = r;
  c.data[i + 1] = g;
  c.data[i + 2] = b;
  c.data[i + 3] = a;
}

function writePNG(canvas, file) {
  const png = new PNG({
    width: canvas.w,
    height: canvas.h,
  });

  png.data = canvas.data;

  writeFileSync(file, PNG.sync.write(png));
}

// ---------------------------------------------------
// DIAMONDS
// ---------------------------------------------------

function fillDiamond(c, x0, y0, w, h, color) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - (w / 2 - 0.5));
      const dy = Math.abs(y - (h / 2 - 0.5));

      if (dx / (w / 2) + dy / (h / 2) <= 1) {
        setPixel(c, x0 + x, y0 + y, color);
      }
    }
  }
}

function strokeDiamond(c, x0, y0, w, h, color) {
  const hw = w / 2;
  const hh = h / 2;

  for (let y = 0; y < hh; y++) {
    const x = Math.round((y * hw) / hh);

    setPixel(c, x0 + hw + x, y0 + y, color);
    setPixel(c, x0 + hw - 1 - x, y0 + y, color);
  }

  for (let y = 0; y < hh; y++) {
    const x = Math.round(((hh - y) * hw) / hh);

    setPixel(c, x0 + hw + x, y0 + hh + y, color);
    setPixel(c, x0 + hw - 1 - x, y0 + hh + y, color);
  }
}

// ---------------------------------------------------
// SIDEWALK
// ---------------------------------------------------

// Draws the sidewalk band exposed by translating the building drawing by
// (insetX, insetY) within the original footprint diamond. The band is the
// crescent: pixels INSIDE the original diamond but OUTSIDE the shifted
// diamond. A curb (darker color) is painted on the outer boundary — pixels
// that are inside the original but have a 4-neighbor outside it.
//
// Direction-agnostic: an NE inset (insetX > 0, insetY < 0) leaves a SW band,
// SE inset leaves a NW band, etc. So a single function handles all four
// sides — the calling code just supplies the appropriate inset.
function drawSidewalkBand(c, fpX, fpY, fpW, fpH, insetX, insetY) {
  const halfW = fpW / 2;
  const halfH = fpH / 2;
  const cxO = fpX + halfW - 0.5;
  const cyO = fpY + halfH - 0.5;
  const cxS = cxO + insetX;
  const cyS = cyO + insetY;

  const insideOrig = (x, y) =>
    Math.abs(x - cxO) / halfW + Math.abs(y - cyO) / halfH <= 1;

  const insideShifted = (x, y) =>
    Math.abs(x - cxS) / halfW + Math.abs(y - cyS) / halfH <= 1;

  for (let y = fpY; y < fpY + fpH; y++) {
    for (let x = fpX; x < fpX + fpW; x++) {
      if (!insideOrig(x, y)) continue;
      if (insideShifted(x, y)) continue;
      // 4-neighbor test to find the outer (curb) edge of the original diamond
      const isCurb =
        !insideOrig(x - 1, y) ||
        !insideOrig(x + 1, y) ||
        !insideOrig(x, y - 1) ||
        !insideOrig(x, y + 1);
      setPixel(c, x, y, isCurb ? SIDEWALK_EDGE : SIDEWALK);
    }
  }
}

// ---------------------------------------------------
// GROUND
// ---------------------------------------------------

function makeGround(color, edgeColor) {
  const c = makeCanvas(TILE_W, TILE_H);

  fillDiamond(c, 0, 0, TILE_W, TILE_H, color);

  if (edgeColor) {
    strokeDiamond(c, 0, 0, TILE_W, TILE_H, edgeColor);
  }

  return c;
}

// ---------------------------------------------------
// BUILDINGS
// ---------------------------------------------------

function makeBuilding(stories, palette, opts = {}) {
  const W = TILE_W * 2;
  const fpH = TILE_H * 2;

  const wallH = stories * TILE_H;

  const H = fpH + wallH;

  // Sidewalk geometry. Each side adds an "away from" vector to the inset:
  //   SW sidewalk ⇒ shift NE   (+2, -1) * depth
  //   SE sidewalk ⇒ shift NW   (-2, -1) * depth
  //   NE sidewalk ⇒ shift SW   (-2, +1) * depth
  //   NW sidewalk ⇒ shift SE   (+2, +1) * depth
  // The resulting crescent (original ∩ NOT shifted) is the sidewalk band,
  // which naturally covers all requested adjacent sides at once.
  // Adjacent pairs (e.g. SW+SE = shift straight N) work cleanly; opposite
  // pairs (SW+NE) cancel out — those aren't generated here, the world
  // layer falls back to a single-side variant when it encounters them.
  const SIDEWALK_DEPTH = 5;
  const awayVecs = {
    sw: [+2, -1],
    se: [-2, -1],
    ne: [-2, +1],
    nw: [+2, +1],
  };
  let insetX = opts.insetX ?? 0;
  let insetY = opts.insetY ?? 0;
  const sidewalks =
    opts.sidewalks ?? (opts.sidewalk ? [opts.sidewalk] : []);
  if (insetX === 0 && insetY === 0) {
    for (const s of sidewalks) {
      const v = awayVecs[s];
      if (!v) continue;
      insetX += v[0] * SIDEWALK_DEPTH;
      insetY += v[1] * SIDEWALK_DEPTH;
    }
  }

  const c = makeCanvas(W + PAD * 2, H + PAD * 2);

  if (insetX !== 0 || insetY !== 0) {
    drawSidewalkBand(
      c,
      PAD,
      H - fpH + PAD,
      W,
      fpH,
      insetX,
      insetY,
    );
  }

  function px(x, y, color, a = 255) {
    setPixel(
      c,
      x + insetX + PAD,
      y + insetY + PAD,
      color,
      a,
    );
  }

  function fillRoof(x, y, w, h, color) {
    fillDiamond(
      c,
      x + insetX + PAD,
      y + insetY + PAD,
      w,
      h,
      color,
    );
  }

  function strokeRoof(x, y, w, h, color) {
    strokeDiamond(
      c,
      x + insetX + PAD,
      y + insetY + PAD,
      w,
      h,
      color,
    );
  }

  const ROOF = palette.roof;
  const ROOF_DARK = shade(ROOF, 0.72);

  const WALL_SE = palette.wallSE;
  const WALL_SW =
    palette.wallSW ?? shade(WALL_SE, 0.82);

  const OUTLINE =
    palette.outline ?? shade(WALL_SE, 0.5);

  // ---------------------------------------------
  // SE WALL
  // ---------------------------------------------

  for (let y = fpH / 2; y < H; y++) {
    let left;
    let right;

    if (y < fpH) {
      left = W - 1 - 2 * (y - fpH / 2);
      right = W - 1;
    } else if (y < fpH / 2 + wallH) {
      left = W / 2;
      right = W - 1;
    } else {
      left = W / 2;
      right =
        W - 1 -
        2 * (y - (fpH / 2 + wallH));
    }

    for (let x = left; x <= right; x++) {
      let col = WALL_SE;

      if ((x + y) % 5 === 0) {
        col = shade(col, 0.9);
      }

      px(x, y, col);
    }
  }

  // ---------------------------------------------
  // SW WALL
  // ---------------------------------------------

  for (let y = fpH / 2; y < H; y++) {
    let left;
    let right;

    if (y < fpH) {
      left = 0;
      right = 2 * (y - fpH / 2);
    } else if (y < fpH / 2 + wallH) {
      left = 0;
      right = W / 2 - 1;
    } else {
      left =
        2 * (y - (fpH / 2 + wallH));
      right = W / 2 - 1;
    }

    for (let x = left; x <= right; x++) {
      let col = WALL_SW;

      if ((x + y) % 6 === 0) {
        col = shade(col, 0.86);
      }

      px(x, y, col);
    }
  }

  // ---------------------------------------------
  // ROOF THICKNESS
  // ---------------------------------------------

  fillRoof(0, 2, W, fpH, ROOF_DARK);

  // ---------------------------------------------
  // MAIN ROOF
  // ---------------------------------------------

  fillRoof(0, 0, W, fpH, ROOF);

  // ---------------------------------------------
  // ROOF OUTLINE
  // ---------------------------------------------

  strokeRoof(0, 0, W, fpH, OUTLINE);

  // ---------------------------------------------
  // WALL OUTLINES
  // ---------------------------------------------

  for (let y = fpH / 2; y < H; y++) {
    let leftX;
    let rightX;

    if (y < fpH) {
      leftX = 2 * (y - fpH / 2);
      rightX =
        W - 1 - 2 * (y - fpH / 2);
    } else if (y < fpH / 2 + wallH) {
      leftX = 0;
      rightX = W - 1;
    } else {
      leftX =
        2 * (y - (fpH / 2 + wallH));

      rightX =
        W -
        1 -
        2 * (y - (fpH / 2 + wallH));
    }

    px(leftX, y, OUTLINE);
    px(rightX, y, OUTLINE);
  }

  // center seam

  for (let y = fpH - 1; y < H; y++) {
    px(
      W / 2 - 1,
      y,
      shade(OUTLINE, 0.8),
    );
  }

  return c;
}

// ---------------------------------------------------
// ASSETS
// ---------------------------------------------------

const ASSETS = [
  {
    file: "road.png",
    build: () =>
      makeGround(
        rgb(0x66686b),
        rgb(0x4a4d52),
      ),
  },

  // ---------------------------------------------
  // RESIDENTIAL
  // ---------------------------------------------

  {
    file: "apartment.png",
    build: () =>
      makeBuilding(2, {
        wallSE: rgb(0xcfbeaa),
        wallSW: rgb(0xb09e8b),

        roof: rgb(0x7fb28b),

        outline: rgb(0x5c8f68),
      }),
  },

  ...(() => {
    const palette = {
      wallSE: rgb(0xcfbeaa),
      wallSW: rgb(0xb09e8b),
      roof: rgb(0x7fb28b),
      outline: rgb(0x5c8f68),
    };
    // Single sides + adjacent pairs. Opposite pairs (SW+NE, SE+NW) can't
    // be expressed with pure translation, so they're omitted; the world
    // falls back to single-side priority for those.
    const variants = [
      ["sw"], ["se"], ["ne"], ["nw"],
      ["se", "sw"], ["ne", "se"], ["ne", "nw"], ["nw", "sw"],
    ];
    return variants.map((sidewalks) => {
      const key = [...sidewalks].sort().join("_");
      return {
        file: `apartment_${key}.png`,
        build: () => makeBuilding(2, palette, { sidewalks }),
      };
    });
  })(),

  {
    file: "house.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xe8dcc8),
        wallSW: rgb(0xcfc2af),

        roof: rgb(0x8fbc8f),

        outline: rgb(0x5c8f68),
      }),
  },

  // ---------------------------------------------
  // COMMERCIAL
  // ---------------------------------------------

  {
    file: "office.png",
    build: () =>
      makeBuilding(2, {
        wallSE: rgb(0xc9d7e8),
        wallSW: rgb(0xaebdce),

        roof: rgb(0x7ea7d6),

        outline: rgb(0x5a86b8),
      }),
  },

  {
    file: "restaurant.png",
    build: () =>
      makeBuilding(1, {
        wallSE: rgb(0xe8d5b0),
        wallSW: rgb(0xd1bf9b),

        roof: rgb(0x6f9fd1),

        outline: rgb(0x5a86b8),
      }),
  },

  // ---------------------------------------------
  // INDUSTRIAL
  // ---------------------------------------------

  {
    file: "factory.png",
    build: () =>
      makeBuilding(2, {
        wallSE: rgb(0xb58c6a),
        wallSW: rgb(0x967255),

        roof: rgb(0xd18a52),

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

        outline: rgb(0xb86f3c),
      }),
  },
];

// ---------------------------------------------------
// MAIN
// ---------------------------------------------------

mkdirSync(OUT_DIR, {
  recursive: true,
});

for (const asset of ASSETS) {
  const canvas = asset.build();

  const path = resolve(
    OUT_DIR,
    asset.file,
  );

  writePNG(canvas, path);

  console.log(
    `  ${asset.file}  ${canvas.w}x${canvas.h}`,
  );
}

console.log(
  `\nWrote ${ASSETS.length} assets to public/assets/placeholder/`,
);