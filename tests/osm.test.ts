import { describe, expect, it } from "vitest";
import { bboxOf, splitAtIntersections, type OverpassWay } from "@/lib/osm";
import { decodePolyline } from "@/lib/tracks";

const way = (id: number, nodes: number[], tags: Record<string, string> = {}): OverpassWay => ({
  type: "way",
  id,
  nodes,
  geometry: nodes.map((n) => ({ lat: 48 + n / 1000, lon: 2 + n / 1000 })),
  tags: { highway: "residential", ...tags },
});

describe("splitAtIntersections", () => {
  it("coupe une voie aux nœuds partagés avec une autre voie", () => {
    // voie A : 1-2-3-4-5, voie B croise A au nœud 3
    const parts = splitAtIntersections([way(1, [1, 2, 3, 4, 5], { name: "Rue A" }), way(2, [10, 3, 11])]);
    const a = parts.filter((p) => p.wayId === 1);
    expect(a).toHaveLength(2);
    expect(a[0].coords).toHaveLength(3); // 1-2-3
    expect(a[1].coords).toHaveLength(3); // 3-4-5
    expect(a[0].name).toBe("Rue A");
    expect(parts.filter((p) => p.wayId === 2)).toHaveLength(2);
  });

  it("ne coupe pas une voie isolée", () => {
    const parts = splitAtIntersections([way(1, [1, 2, 3, 4])]);
    expect(parts).toHaveLength(1);
    expect(parts[0].coords).toHaveLength(4);
  });

  it("gère une boucle (nœud de départ = nœud d'arrivée)", () => {
    const parts = splitAtIntersections([way(1, [1, 2, 3, 1])]);
    expect(parts.flatMap((p) => p.coords).length).toBeGreaterThanOrEqual(4);
  });
});

describe("helpers", () => {
  it("décode une polyline Strava en [lon, lat]", () => {
    const coords = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(coords[0]).toEqual([-120.2, 38.5]);
    expect(coords).toHaveLength(3);
    expect(decodePolyline(null)).toEqual([]);
  });

  it("calcule l'emprise d'un polygone", () => {
    expect(
      bboxOf({ type: "Polygon", coordinates: [[[2, 48], [3, 48], [3, 49], [2, 48]]] }),
    ).toEqual({ s: 48, w: 2, n: 49, e: 3 });
  });
});
