import { Application, Container, FederatedPointerEvent } from "pixi.js";
import { loadAssets, type LoadedAsset } from "./assets";
import { screenToTile } from "./iso";
import { World } from "./world";
import { buildPalette } from "./palette";
import { clearSave, loadSave, writeSave } from "./persistence";

const GRID_SIZE = 32;

async function main(): Promise<void> {
  const stageEl = document.getElementById("stage") as HTMLDivElement;
  const paletteEl = document.getElementById("palette") as HTMLDivElement;

  const app = new Application();
  await app.init({
    resizeTo: stageEl,
    background: 0x6fb4d4,
    antialias: true,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1,
  });
  stageEl.appendChild(app.canvas);

  const assets = await loadAssets();
  const world = new World(GRID_SIZE);

  const saved = loadSave();
  if (saved) world.restore(saved, assets);

  const persist = () => writeSave(world.serialize());

  const camera = new Container();
  camera.addChild(world.root);
  app.stage.addChild(camera);

  const clearBtn = document.getElementById("clear-btn");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (!confirm("Clear the whole city? This can't be undone.")) return;
      world.clearAll();
      clearSave();
    });
  }

  const center = () => {
    camera.position.set(app.screen.width / 2, app.screen.height / 3);
  };
  center();
  app.renderer.on("resize", center);

  let selected: LoadedAsset | null = null;
  buildPalette(paletteEl, {
    assets,
    onSelect: (asset) => {
      selected = asset;
      // hide stale highlight while user moves to grid
      world.hideHighlight();
    },
  });

  let dragging = false;
  let dragMoved = false;
  let dragStart = { x: 0, y: 0 };
  let camStart = { x: 0, y: 0 };
  app.stage.eventMode = "static";
  app.stage.hitArea = app.screen;

  app.stage.on("pointerdown", (e: FederatedPointerEvent) => {
    if (e.button === 2) return;
    dragging = true;
    dragMoved = false;
    dragStart = { x: e.global.x, y: e.global.y };
    camStart = { x: camera.position.x, y: camera.position.y };
  });

  app.stage.on("pointermove", (e: FederatedPointerEvent) => {
    if (dragging) {
      const dx = e.global.x - dragStart.x;
      const dy = e.global.y - dragStart.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      camera.position.set(camStart.x + dx, camStart.y + dy);
    }
    const { tx, ty } = tileUnderPointer(e, camera);
    if (selected) {
      const { w, h } = selected.def.footprint;
      const valid = world.canPlace(tx, ty, selected.def);
      world.showHighlight(tx, ty, w, h, valid);
    } else {
      world.showHighlight(tx, ty, 1, 1, true);
    }
  });

  app.stage.on("pointerupoutside", () => {
    dragging = false;
  });

  app.stage.on("pointerup", (e: FederatedPointerEvent) => {
    const wasDrag = dragMoved;
    dragging = false;
    dragMoved = false;
    if (wasDrag) return;
    if (e.button !== 0) return;
    if (!selected) return;
    const { tx, ty } = tileUnderPointer(e, camera);
    if (world.place(tx, ty, selected)) persist();
  });

  stageEl.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const rect = stageEl.getBoundingClientRect();
    const sx = (e.clientX - rect.left - camera.position.x) / camera.scale.x;
    const sy = (e.clientY - rect.top - camera.position.y) / camera.scale.y;
    const { tx, ty } = screenToTile(sx, sy);
    world.erase(tx, ty);
    persist();
  });

  stageEl.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = stageEl.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const next = Math.min(3, Math.max(0.4, camera.scale.x * factor));
      const actual = next / camera.scale.x;
      camera.position.set(
        px - (px - camera.position.x) * actual,
        py - (py - camera.position.y) * actual,
      );
      camera.scale.set(next);
    },
    { passive: false },
  );
}

function tileUnderPointer(e: FederatedPointerEvent, camera: Container) {
  const local = e.getLocalPosition(camera);
  return screenToTile(local.x, local.y);
}

main().catch((err) => {
  console.error(err);
  const stage = document.getElementById("stage");
  if (stage) stage.innerHTML = `<pre style="color:white;padding:20px">${String(err)}</pre>`;
});
