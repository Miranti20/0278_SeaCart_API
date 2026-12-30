import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import { one, pool, query, transaction } from './db.js';
import { field, choice, point, requireThat } from './validation.js';

export const auth = Router();
const secret = process.env.JWT_SECRET;
requireThat(secret?.length >= 32, 'Isi JWT_SECRET minimal 32 karakter acak di .env.');
const hash = token => createHash('sha256').update(token).digest('hex');
const expired = 'Sesi berakhir. Silakan masuk kembali.';
const access = (uid, sid) => jwt.sign({ uid, sid }, secret, {
  expiresIn: '15m', algorithm: 'HS256', issuer: 'seacart'
});
const profileSql = `SELECT u.id,u.name,u.email,u.role,s.id store_id,s.name store_name,
  COALESCE(s.status,'Aktif') status,s.reason,s.latitude,s.longitude
  FROM users u LEFT JOIN stores s ON s.user_id=u.id `;
const profile = (db, id) => one(db, profileSql + 'WHERE u.id=?', [id]);

auth.use(rateLimit({ windowMs: 60000, limit: 60, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Terlalu banyak permintaan. Coba lagi sebentar.' } }));

function credentials(body) {
  const email = field(body.email, 'Email', 190).toLowerCase();
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Format email belum benar.');
  const password = body.password;
  requireThat(typeof password === 'string' && password.trim().length >= 8 && Buffer.byteLength(password) <= 72,
    'Kata sandi minimal 8 karakter dan maksimal 72 bita.');
  return { email, password };
}

auth.post('/register', async (req, res) => {
  const { email, password } = credentials(req.body);
  const name = field(req.body.name, 'Nama');
  const role = choice(req.body.role, ['Pembeli','Penjual'], 'peran');
  const password_hash = await bcrypt.hash(password, 12);
  await transaction(async db => {
    const user = await query(db, 'INSERT INTO users SET ?', { name, role, email, password_hash });
    if (role === 'Penjual') {
      await query(db, 'INSERT INTO stores SET ?', {
        user_id: user.insertId, name: field(req.body.store_name, 'Nama toko', 120), ...point(req.body)
      });
    }
  });
  res.status(201).json({ message: 'Pendaftaran berhasil. Silakan masuk.' });
});

auth.post('/login', async (req, res) => {
  const { email, password } = credentials(req.body);
  const user = await one(pool, 'SELECT id,password_hash FROM users WHERE email=?', [email]);
  requireThat(user && await bcrypt.compare(password, user.password_hash), 'Email atau kata sandi salah.', 401);
  const refreshToken = randomBytes(48).toString('hex');
  const session = await query(pool, `INSERT INTO refresh_tokens (user_id,token_hash,expires_at)
    VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 DAY))`, [user.id, hash(refreshToken)]);
  res.json({ accessToken: access(user.id, session.insertId), refreshToken, user: await profile(pool, user.id) });
});

auth.post('/refresh', async (req, res) => {
  const token = field(req.body.refreshToken, 'Token sesi', 128);
  const session = await one(pool, `SELECT id,user_id FROM refresh_tokens
    WHERE token_hash=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP()`, [hash(token)]);
  requireThat(session, expired, 401);
  res.json({ accessToken: access(session.user_id, session.id), refreshToken: token, user: await profile(pool, session.user_id) });
});

auth.post('/logout', async (req, res) => {
  const token = field(req.body.refreshToken, 'Token sesi', 128);
  await query(pool, 'UPDATE refresh_tokens SET revoked_at=UTC_TIMESTAMP() WHERE token_hash=?', [hash(token)]);
  res.json({ message: 'Berhasil keluar.' });
});

export async function session(req, res, next) {
  let claims;
  try {
    const raw = req.get('authorization') || '';
    claims = jwt.verify(raw.replace(/^Bearer /, ''), secret, { algorithms: ['HS256'], issuer: 'seacart' });
  } catch {
    return res.status(401).json({ message: expired });
  }
  req.user = await one(pool, profileSql + `JOIN refresh_tokens t ON t.user_id=u.id
    WHERE u.id=? AND t.id=? AND t.revoked_at IS NULL AND t.expires_at>UTC_TIMESTAMP()`, [claims.uid, claims.sid]);
  requireThat(req.user, expired, 401);
  next();
}

export function role(...roles) {
  return (req, res, next) => {
    requireThat(roles.includes(req.user.role), 'Anda tidak memiliki akses ke fitur ini.', 403);
    next();
  };
}
export const admin = role('Super Admin');
export const buyer = role('Pembeli');
export const seller = role('Penjual');
