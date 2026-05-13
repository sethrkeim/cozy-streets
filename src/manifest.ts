// The curated set of placeable assets. Each entry declares its footprint in
// tiles (1x1 for roads, 2x2 for buildings), which layer it occupies, and its
// display category in the palette.

export type Layer = "ground" | "structure";
export type RoadSide = "sw" | "se" | "ne" | "nw";

export interface AssetDef {
  id: string;
  name: string;
  file: string; // path under /assets/
  footprint: { w: number; h: number };
  layer: Layer;
  category: string;
  // Ground tiles flagged as roads satisfy the "buildings must be adjacent to
  // a road" rule. Other ground types (future grass/water/etc.) won't.
  isRoad?: boolean;
  // Optional texture variants keyed by which side has an adjacent road.
  // When present, the placed building swaps to the matching variant.
  variants?: Partial<Record<RoadSide, string>>;
}

export const MANIFEST: AssetDef[] = [
  {
    id: "road-cobble",
    name: "Cobblestone Road",
    file: "/assets/placeholder/road.png",
    footprint: { w: 1, h: 1 },
    layer: "ground",
    category: "Roads",
    isRoad: true,
  },
  {
    id: "building-restaurant",
    name: "Restaurant",
    file: "/assets/placeholder/restaurant.png",
    footprint: { w: 2, h: 2 },
    layer: "structure",
    category: "Buildings",
  },
  {
    id: "building-apartment",
    name: "Apartment",
    file: "/assets/placeholder/apartment.png",
    footprint: { w: 2, h: 2 },
    layer: "structure",
    category: "Buildings",
    variants: {
      sw: "/assets/placeholder/apartment_sw_road.png",
      se: "/assets/placeholder/apartment_se_road.png",
      ne: "/assets/placeholder/apartment_ne_road.png",
      nw: "/assets/placeholder/apartment_nw_road.png",
    },
  },
  {
    id: "building-office",
    name: "Office",
    file: "/assets/placeholder/office.png",
    footprint: { w: 2, h: 2 },
    layer: "structure",
    category: "Buildings",
  },
];
