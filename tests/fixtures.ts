/** Générateurs de fichiers d'activité de test (GPX, TCX, FIT). */
import { Encoder, Profile } from "@garmin/fitsdk";
import type { LngLat } from "@/lib/importer/parse";

export function gpx(coords: LngLat[], start: Date, opts: { name?: string; type?: string } = {}) {
  const pts = coords
    .map(([lng, lat], i) => `<trkpt lon="${lng}" lat="${lat}"><ele>35</ele><time>${new Date(start.getTime() + i * 5000).toISOString()}</time></trkpt>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="StravaGPX" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
 <metadata><time>${start.toISOString()}</time></metadata>
 <trk><name>${opts.name ?? "Sortie"}</name><type>${opts.type ?? "running"}</type><trkseg>
${pts}
 </trkseg></trk>
</gpx>`;
}

export function tcx(coords: LngLat[], start: Date, sport = "Biking") {
  const pts = coords
    .map(
      ([lng, lat], i) =>
        `<Trackpoint><Time>${new Date(start.getTime() + i * 5000).toISOString()}</Time><Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lng}</LongitudeDegrees></Position></Trackpoint>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
<Activities><Activity Sport="${sport}"><Id>${start.toISOString()}</Id><Lap StartTime="${start.toISOString()}"><Track>
<Trackpoint><Time>${start.toISOString()}</Time></Trackpoint>
${pts}
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
}

const SEMI = 2 ** 31 / 180;

export function fit(coords: LngLat[], start: Date, sport = "running"): Uint8Array {
  const enc = new Encoder();
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: "activity", manufacturer: "development", product: 0, timeCreated: start, serialNumber: 1 } as never);
  coords.forEach(([lng, lat], i) =>
    enc.onMesg(Profile.MesgNum.RECORD, {
      timestamp: new Date(start.getTime() + i * 5000),
      positionLat: Math.round(lat * SEMI),
      positionLong: Math.round(lng * SEMI),
    } as never),
  );
  enc.onMesg(Profile.MesgNum.SESSION, { timestamp: start, startTime: start, sport, totalElapsedTime: coords.length * 5 } as never);
  return enc.close();
}
