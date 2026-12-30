import { integer, point, requireThat } from './validation.js';

export const shippingFee = meters => Math.floor(meters / 2000) * 5000;

export async function route(origin, destination) {
  const a = point(origin);
  const b = point(destination);
  const demo = process.env.DEMO_ROUTE;
  const failure = 'Rute tidak ditemukan. Ganti alamat atau coba lagi.';
  if (demo && process.env.NODE_ENV === 'test') {
    requireThat(demo !== 'fail', failure, 422);
    return { distance_meters: integer(demo, 'Jarak uji', 0), route_source: 'Simulasi' };
  }
  const base = (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
  const coordinates = [a,b].map(p => p.longitude + ',' + p.latitude).join(';');
  let result;
  try {
    const response = await fetch(base + '/route/v1/driving/' + coordinates + '?overview=false', {
      signal: AbortSignal.timeout(Number(process.env.ROUTE_TIMEOUT_MS || 6500))
    });
    if (!response.ok) throw new Error('OSRM');
    result = await response.json();
  } catch {
    requireThat(false, failure, 503);
  }
  const meters = result?.routes?.[0]?.distance;
  requireThat(result?.code === 'Ok' && Number.isFinite(meters) && meters >= 0 && meters <= 2147483647, failure);
  return { distance_meters: Math.floor(meters), route_source: 'Rute jalan' };
}
