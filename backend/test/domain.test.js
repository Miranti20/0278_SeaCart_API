import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, shippingFee } from '../src/shipping.js';
import { mimeOf, point } from '../src/validation.js';

test('UJI-05 tarif hanya naik setiap 2.000 meter penuh', () => {
  assert.deepEqual([0,1999,2000,3999,4000,5999,6000].map(shippingFee),[0,0,5000,5000,10000,10000,15000]);
});
test('Titik kosong dan rute gagal tidak mendapat ongkir gratis',async () => {
  assert.throws(() => point({latitude:'',longitude:110}));
  const pin = {latitude:-7.81,longitude:110.32};
  process.env.NODE_ENV = 'test';
  process.env.DEMO_ROUTE = 'fail';
  await assert.rejects(route(pin,pin),/Rute tidak ditemukan/);
});
test('Jenis berkas harus cocok dengan isi', () => {
  const buffer = Buffer.from('%PDF-1.4\n%%EOF');
  assert.throws(() => mimeOf({buffer,mimetype:'image/jpeg'}));
  assert.throws(() => mimeOf({buffer,mimetype:'application/pdf'},true));
  assert.equal(mimeOf({buffer,mimetype:'application/pdf'}),'application/pdf');
});
