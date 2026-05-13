import type { LoadedAsset } from "./assets";

export interface PaletteOpts {
  assets: Map<string, LoadedAsset>;
  onSelect: (asset: LoadedAsset | null) => void;
}

export function buildPalette(host: HTMLElement, opts: PaletteOpts): void {
  host.innerHTML = "";

  let selectedBtn: HTMLButtonElement | null = null;
  const select = (btn: HTMLButtonElement | null, asset: LoadedAsset | null) => {
    if (selectedBtn) selectedBtn.classList.remove("selected");
    selectedBtn = btn;
    if (btn) btn.classList.add("selected");
    opts.onSelect(asset);
  };

  // group by category, preserving manifest order within each
  const groups = new Map<string, LoadedAsset[]>();
  for (const asset of opts.assets.values()) {
    const list = groups.get(asset.def.category) ?? [];
    list.push(asset);
    groups.set(asset.def.category, list);
  }

  for (const [title, assets] of groups) {
    const section = document.createElement("section");
    section.className = "group";
    const h2 = document.createElement("h2");
    h2.textContent = title;
    section.appendChild(h2);

    const tiles = document.createElement("div");
    tiles.className = "tiles";
    for (const asset of assets) {
      const btn = document.createElement("button");
      btn.title = asset.def.name;

      const img = document.createElement("img");
      img.src = asset.def.file;
      img.alt = asset.def.name;
      btn.appendChild(img);

      const label = document.createElement("span");
      label.className = "label";
      label.textContent = asset.def.name;
      btn.appendChild(label);

      btn.addEventListener("click", () => {
        if (selectedBtn === btn) select(null, null);
        else select(btn, asset);
      });
      tiles.appendChild(btn);
    }
    section.appendChild(tiles);
    host.appendChild(section);
  }
}
