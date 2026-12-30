import 'dotenv/config';
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';

export const database = process.env.DB_NAME || 'seacart';
export const settings = {
  host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER, password: process.env.DB_PASSWORD,
  ...(process.env.DB_PUBLIC_KEY ? {serverPublicKey: readFileSync(process.env.DB_PUBLIC_KEY, 'utf8')} : {}),
  charset: 'utf8mb4', timezone: 'Z', decimalNumbers: true
};
export const pool = mysql.createPool({ ...settings, database, connectionLimit: 12 });
pool.on('connection', connection => connection.query("SET time_zone = '+00:00'"));

export async function query(db, sql, params = []) {
  const [rows] = await db.query(sql, params);
  return rows;
}

export async function one(db, sql, params = []) {
  const rows = await query(db, sql, params);
  return rows[0];
}

export async function transaction(operation) {
  const db = await pool.getConnection();
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.beginTransaction();
    const result = await operation(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

export async function audit(db, user, action, { order, reason, target, attachment } = {}) {
  await query(db, 'INSERT INTO audit_logs SET ?', {
    user_id: user?.id ?? null, action, reason: reason || null, target: target || null,
    order_id: order?.id ?? null, order_status: order?.status ?? null,
    payment_status: order?.payment_status ?? null, attachment_id: attachment || null
  });
}
