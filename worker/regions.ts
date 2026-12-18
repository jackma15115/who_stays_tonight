// Reused from reference atom-horde backend: region shards + haversine + DO locationHint.
export type LocationHint = 'wnam' | 'enam' | 'sam' | 'weur' | 'eeur' | 'apac' | 'oc' | 'afr' | 'me';

export interface RegionInfo {
  id: string;
  hint: LocationHint;
  lat: number;
  lon: number;
  neighbors: string[];
}

export const REGIONS: Record<string, RegionInfo> = {
  'AS-E':  { id: 'AS-E',  hint: 'apac', lat: 31,  lon: 121,  neighbors: ['AS-SE', 'OC'] },
  'AS-SE': { id: 'AS-SE', hint: 'apac', lat: 5,   lon: 105,  neighbors: ['AS-E', 'AS-S', 'OC'] },
  'AS-S':  { id: 'AS-S',  hint: 'apac', lat: 20,  lon: 77,   neighbors: ['AS-SE', 'ME'] },
  OC:      { id: 'OC',    hint: 'oc',   lat: -30, lon: 145,  neighbors: ['AS-SE', 'AS-E'] },
  'EU-W':  { id: 'EU-W',  hint: 'weur', lat: 49,  lon: 5,    neighbors: ['EU-E', 'AF', 'NA-E'] },
  'EU-E':  { id: 'EU-E',  hint: 'eeur', lat: 52,  lon: 25,   neighbors: ['EU-W', 'ME'] },
  ME:      { id: 'ME',    hint: 'me',   lat: 26,  lon: 48,   neighbors: ['EU-E', 'AS-S', 'AF'] },
  AF:      { id: 'AF',    hint: 'afr',  lat: 0,   lon: 20,   neighbors: ['EU-W', 'ME'] },
  'NA-W':  { id: 'NA-W',  hint: 'wnam', lat: 38,  lon: -120, neighbors: ['NA-E', 'SA'] },
  'NA-E':  { id: 'NA-E',  hint: 'enam', lat: 39,  lon: -77,  neighbors: ['NA-W', 'SA', 'EU-W'] },
  SA:      { id: 'SA',    hint: 'sam',  lat: -20, lon: -55,  neighbors: ['NA-E', 'NA-W'] },
};

const COUNTRY: Record<string, string> = {};
const put = (region: string, list: string) => list.split(' ').forEach((c) => (COUNTRY[c] = region));
put('AS-E', 'CN HK MO TW JP KR KP MN');
put('AS-SE', 'SG MY TH VN PH ID KH LA MM BN TL');
put('AS-S', 'IN PK BD LK NP BT MV AF');
put('OC', 'AU NZ PG FJ NC PF WS TO VU SB GU');
put('EU-W', 'GB IE FR DE NL BE LU CH AT ES PT IT MT DK NO SE FI IS MC AD LI SM VA');
put('EU-E', 'PL CZ SK HU RO BG GR CY SI HR BA RS ME MK AL XK EE LV LT BY UA MD RU');
put('ME', 'TR IL PS JO LB SY IQ IR SA AE QA BH KW OM YE GE AM AZ KZ UZ TM KG TJ');
put('AF', 'EG LY TN DZ MA SD ET KE TZ UG RW NG GH CI SN CM AO ZA NA BW ZW ZM MZ MG');
put('NA-E', 'CA US MX PR CU DO JM BS HT GT BZ HN SV NI CR PA');
put('SA', 'BR AR CL PE CO VE EC BO PY UY GY SR');

export interface GeoInfo {
  region: string;
  colo: string;
  lat: number;
  lon: number;
  country: string;
}

export function regionFromCf(cf: Record<string, unknown> | undefined, debugRegion?: string | null): GeoInfo {
  if (debugRegion && REGIONS[debugRegion]) {
    const r = REGIONS[debugRegion];
    return { region: r.id, colo: 'DBG-' + r.id, lat: r.lat, lon: r.lon, country: '??' };
  }
  const country = String(cf?.country ?? '');
  const lat = Number(cf?.latitude ?? NaN);
  const lon = Number(cf?.longitude ?? NaN);
  let region = COUNTRY[country];
  if ((country === 'US' || country === 'CA' || country === 'MX') && Number.isFinite(lon)) {
    region = lon < -100 ? 'NA-W' : 'NA-E';
  }
  if (!region) {
    const cont = String(cf?.continent ?? '');
    region =
      cont === 'EU' ? 'EU-W'
        : cont === 'NA' ? 'NA-E'
          : cont === 'SA' ? 'SA'
            : cont === 'OC' || cont === 'AN' ? 'OC'
              : cont === 'AF' ? 'AF'
                : cont === 'AS' ? 'AS-SE'
                  : 'NA-E';
  }
  const r = REGIONS[region];
  return {
    region,
    colo: String(cf?.colo ?? 'UNK'),
    lat: Number.isFinite(lat) ? lat : r.lat,
    lon: Number.isFinite(lon) ? lon : r.lon,
    country: country || '??',
  };
}

export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (bLat - aLat) * toRad;
  const dLon = (bLon - aLon) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function hintForPlayers(points: { lat: number; lon: number }[]): LocationHint {
  let x = 0, y = 0, z = 0;
  for (const p of points) {
    const la = (p.lat * Math.PI) / 180;
    const lo = (p.lon * Math.PI) / 180;
    x += Math.cos(la) * Math.cos(lo);
    y += Math.cos(la) * Math.sin(lo);
    z += Math.sin(la);
  }
  const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  let best = REGIONS['AS-E'];
  let bd = Infinity;
  for (const r of Object.values(REGIONS)) {
    const d = haversineKm(lat, lon, r.lat, r.lon);
    if (d < bd) {
      bd = d;
      best = r;
    }
  }
  return best.hint;
}
