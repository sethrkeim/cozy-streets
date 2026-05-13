// Flood-fill chroma key for AI-generated PNGs that ship without a real alpha
// channel. We seed by quantizing every edge pixel's color into a bucket set
// (handles checkerboard, gradient, or solid-color backgrounds equally well),
// then flood inward marking any reachable pixel whose bucket is in the set.
//
// Why bucketed instead of distance-from-seed: distance breaks when the bg has
// a wide color range (e.g., a checkerboard 100+ apart in RGB), because a
// single 1-pixel anti-aliased transition can fall outside any seed's
// tolerance and stop the flood. Buckets handle this by simply allowing every
// color that *appears on the edge* to be considered background.
//
// The asset is protected by (a) bucket precision — only colors actually
// present on the edge are bg — and (b) the flood-fill being connected-from-
// edge, so interior asset pixels that coincidentally share a bg color are
// never reached.

const BUCKET_BITS = 3; // 8-step quantization per channel → 32^3 buckets

export async function loadImageAsTransparent(url: string): Promise<HTMLCanvasElement> {
  const img = await loadImage(url);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D context unavailable");
  ctx.drawImage(img, 0, 0);

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  floodFillFromEdges(data);
  return cropToOpaque(data);
}

// Walks the alpha-keyed pixels to find the bounding box of opaque content,
// then returns a fresh canvas containing just that region. Removes the
// transparent padding the AI generator left around the asset, so a sprite
// anchored at (0.5, 1.0) lands on the bottom of the actual content rather
// than on the bottom of the now-empty source image.
function cropToOpaque(data: ImageData): HTMLCanvasElement {
  const { width: w, height: h, data: px } = data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) {
    // Entire image was background — return a 1x1 transparent canvas
    const empty = document.createElement("canvas");
    empty.width = 1;
    empty.height = 1;
    return empty;
  }
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  const octx = out.getContext("2d");
  if (!octx) throw new Error("2D context unavailable");
  // Reuse the chroma-keyed ImageData by drawing it into a temp canvas and
  // then cropping with drawImage.
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const tctx = tmp.getContext("2d");
  if (!tctx) throw new Error("2D context unavailable");
  tctx.putImageData(data, 0, 0);
  octx.drawImage(tmp, minX, minY, cw, ch, 0, 0, cw, ch);
  return out;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

function bucketKey(r: number, g: number, b: number): number {
  return (
    ((r >> BUCKET_BITS) << 16) |
    ((g >> BUCKET_BITS) << 8) |
    (b >> BUCKET_BITS)
  );
}

function floodFillFromEdges(data: ImageData): void {
  const { width: w, height: h, data: px } = data;

  // If the image already has a real alpha channel (any corner pixel is
  // transparent), trust it — don't seed buckets from edge pixels, because
  // doing so would treat any opaque-edge content (e.g., a wall touching the
  // image edge) as background and erase it. Crop will still run downstream.
  const corners = [0, w - 1, (h - 1) * w, (h - 1) * w + (w - 1)];
  for (const c of corners) {
    if (px[c * 4 + 3] < 255) return;
  }

  const visited = new Uint8Array(w * h);
  const stack: number[] = [];

  // Build the bg-bucket set from every edge pixel.
  const bgBuckets = new Set<number>();
  const addEdgeAt = (i: number) => {
    bgBuckets.add(bucketKey(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]));
    if (!visited[i]) {
      visited[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    addEdgeAt(x);
    addEdgeAt((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    addEdgeAt(y * w);
    addEdgeAt(y * w + (w - 1));
  }

  while (stack.length) {
    const i = stack.pop()!;
    px[i * 4 + 3] = 0;
    const x = i % w;
    const y = (i / w) | 0;

    if (x > 0) tryNeighbor(i - 1);
    if (x < w - 1) tryNeighbor(i + 1);
    if (y > 0) tryNeighbor(i - w);
    if (y < h - 1) tryNeighbor(i + w);
  }

  function tryNeighbor(ni: number): void {
    if (visited[ni]) return;
    const r = px[ni * 4];
    const g = px[ni * 4 + 1];
    const b = px[ni * 4 + 2];
    if (bgBuckets.has(bucketKey(r, g, b))) {
      visited[ni] = 1;
      stack.push(ni);
    }
  }
}
