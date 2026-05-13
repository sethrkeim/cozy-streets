import type { SaveState } from "./world";
import { SAVE_VERSION } from "./world";

const KEY = "cozy-streets:save";

export function loadSave(): SaveState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveState;
    if (parsed.version !== SAVE_VERSION) return null;
    if (!Array.isArray(parsed.placements)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSave(state: SaveState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Quota or storage disabled — silently drop. Sandbox doesn't need to crash.
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
