import multer from 'multer';
import { query } from './db.js';

export function requireThat(ok, message, status = 422) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

export function field(value, label, max = 100, optional = false) {
  const str = typeof value === 'string' ? value.trim() : '';
  requireThat((optional || str.length) && str.length <= max, label + ' wajib diisi dengan benar (maks. ' + max + ' karakter).');
  return str;
}

export function integer(value, label = 'ID', min = 1, max = 2147483647) {
  const number = Number(value);
  requireThat(/^\d+$/.test(String(value)) && Number.isSafeInteger(number) && number >= min && number <= max,
    label + ' harus berupa bilangan bulat dari ' + min + ' hingga ' + max + '.');
  return number;
}

export function choice(value, options, label) {
  requireThat(options.includes(value), 'Pilihan ' + label + ' tidak valid.');
  return value;
}

export function flag(v) {
  requireThat([0,1,'0','1','true','false',true,false].includes(v), 'Pilihan ya/tidak tidak valid.');
  return [1,'1','true',true].includes(v);
}

export function point(data) {
  const latitude = Number(data.latitude);
  const longitude = Number(data.longitude);
  const valid = [data.latitude, data.longitude].every(v => /^-?\d+(\.\d+)?$/.test(String(v)));
  requireThat(valid && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0), 'Titik koordinat tidak valid. Pilih ulang lokasi.');
  return { latitude, longitude };
}

export function page(query) {
  const current = integer(query.page ?? 1, 'Halaman', 1, 1000000);
  const limit = integer(query.limit ?? 20, 'Batas', 1, 20);
  return [limit, (current - 1) * limit];
}

export const search = q => '%' + field(q, 'Pencarian', 120, true) + '%';
export const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 20, fieldSize: 8192 }
}).single('file');

export function mimeOf(file, photo = false) {
  const buf = file?.buffer;
  requireThat(buf?.length, 'Pilih berkas untuk diunggah.');
  const jpeg = buf.subarray(0, 3).toString('hex') === 'ffd8ff' && buf.subarray(-2).toString('hex') === 'ffd9';
  const png = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && buf.subarray(12, 16).toString() === 'IHDR' && buf.includes('IEND');
  const pdf = buf.subarray(0, 5).toString() === '%PDF-' && buf.subarray(-1024).includes('%%EOF');
  const type = jpeg ? 'image/jpeg' : png ? 'image/png' : pdf && !photo ? 'application/pdf' : null;
  requireThat(type && [type,'application/octet-stream'].includes(file.mimetype),
    photo ? 'Foto harus berupa JPG atau PNG.' : 'Berkas harus berupa JPG, PNG, atau PDF yang valid.');
  return type;
}

export async function saveFile(db, user, file, kind) {
  const mime = mimeOf(file, kind === 'product');
  const result = await query(db, 'INSERT INTO uploads SET ?', { owner_id: user.id, kind, mime, bytes: file.buffer });
  return result.insertId;
}
