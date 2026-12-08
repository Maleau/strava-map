export type CatalogEntry = { slug: string; name: string; osmRef: string; group: string };

const ARRONDISSEMENTS: [number, number][] = [
  [1, 20727], [2, 9542], [3, 20742], [4, 9597], [5, 20873], [6, 9527], [7, 9521],
  [8, 20872], [9, 9537], [10, 9528], [11, 9533], [12, 9525], [13, 9530], [14, 9522],
  [15, 9520], [16, 9517], [17, 9519], [18, 9531], [19, 9552], [20, 9529],
];

export const CATALOG: CatalogEntry[] = [
  { slug: "bois-de-vincennes", name: "Bois de Vincennes", osmRef: "R18047835", group: "Parcs & bois" },
  { slug: "bois-de-boulogne", name: "Bois de Boulogne", osmRef: "R16731685", group: "Parcs & bois" },
  { slug: "buttes-chaumont", name: "Parc des Buttes-Chaumont", osmRef: "W173204460", group: "Parcs & bois" },
  { slug: "parc-de-saint-cloud", name: "Parc de Saint-Cloud", osmRef: "R10885726", group: "Parcs & bois" },
  { slug: "paris", name: "Tout Paris", osmRef: "R7444", group: "Villes" },
  ...ARRONDISSEMENTS.map(([n, rel]) => ({
    slug: `paris-${n}`,
    name: `Paris ${n === 1 ? "1er" : `${n}e`} arrondissement`,
    osmRef: `R${rel}`,
    group: "Arrondissements de Paris",
  })),
];

export function catalogEntry(slug: string) {
  return CATALOG.find((c) => c.slug === slug);
}

/**
 * Espaces fermés au public mais non signalés comme tels dans OpenStreetMap : les voies
 * situées à l'intérieur sont exclues, comme celles des zones privées détectées automatiquement.
 * Format Overpass : "way(id)" ou "relation(id)".
 */
export const MANUAL_CLOSED_AREAS: { osm: string; name: string }[] = [
  { osm: "way(26007827)", name: "Pelouse de Reuilly (bois de Vincennes)" },
];
