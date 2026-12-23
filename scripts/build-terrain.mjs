// Samples the real mountains around the Wailupe court from the USGS 3D Elevation Program
// (public domain) and writes them to src/render/wailupeTerrain.ts.
//
// The samples are rings around the court, closer together near it: AZIMUTHS points on each ring,
// turned so that -z in the game looks up the valley (compass bearing HEADING).
//
// Usage: npm run terrain   (only needed to change the area or the detail)
import { writeFileSync } from 'node:fs';

const LAT = 21.292692;
const LON = -157.754699;
const HEADING = 12;
const AZIMUTHS = 128;
const RINGS = 30;
const NEAR = 50;
const FAR = 4200;
const SERVICE =
  'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples';

const radii = Array.from({ length: RINGS }, (_, i) =>
  Math.round(NEAR * (FAR / NEAR) ** (i / (RINGS - 1))),
);
const at = (bearing, r) => {
  const b = (bearing * Math.PI) / 180;
  return [
    LON + (Math.sin(b) * r) / (111_320 * Math.cos((LAT * Math.PI) / 180)),
    LAT + (Math.cos(b) * r) / 110_720,
  ];
};
const points = [[LON, LAT]];
for (const r of radii)
  for (let a = 0; a < AZIMUTHS; a++) points.push(at(HEADING + (a * 360) / AZIMUTHS, r));

/** Heights for up to 200 points; the service is moody, so try a few times. */
async function sample(part, tries = 5) {
  try {
    const res = await fetch(SERVICE, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      body: new URLSearchParams({
        geometry: JSON.stringify({ points: part, spatialReference: { wkid: 4326 } }),
        geometryType: 'esriGeometryMultipoint',
        returnFirstValueOnly: 'true',
        interpolation: 'RSP_BilinearInterpolation',
        f: 'json',
      }),
    });
    const { samples } = await res.json();
    if (!samples?.length) throw new Error('no samples');
    const got = new Map(samples.map((s) => [s.locationId, Number(s.value)]));
    // The sea has no samples: call it sea level.
    return part.map((_, k) => (Number.isFinite(got.get(k)) ? got.get(k) : 0));
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return sample(part, tries - 1);
  }
}
const batches = [];
for (let i = 0; i < points.length; i += 200) batches.push(points.slice(i, i + 200));
const results = Array(batches.length);
let next = 0;
await Promise.all(
  Array.from({ length: 3 }, async () => {
    while (next < batches.length) {
      const k = next++;
      results[k] = await sample(batches[k]);
    }
  }),
);
const heights = results.flat();
const base = heights[0];
const rel = Int16Array.from(heights.slice(1).map((h) => Math.round((h - base) * 10)));
const data = Buffer.from(rel.buffer).toString('base64');
writeFileSync(
  'src/render/wailupeTerrain.ts',
  `// Made by scripts/build-terrain.mjs from USGS 3DEP elevation data (public domain). Don't edit.
/** The land around the Wailupe court: height above the court on rings of points around it. */
export const WAILUPE_TERRAIN = {
  /** Points per ring, clockwise from up the valley. */
  azimuths: ${AZIMUTHS},
  /** Ring radii, metres. */
  radii: [${radii.join(', ')}],
  /** Heights in decimetres, ring by ring: 16-bit integers in base64. */
  data: '${data}',
};
`,
);
console.log(
  `court ${base.toFixed(1)} m; land ${Math.min(...heights).toFixed(0)}..${Math.max(...heights).toFixed(0)} m`,
);
