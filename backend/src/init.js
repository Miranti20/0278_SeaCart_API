import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { upgrade } from './migrate.js';
import { settings, database } from './db.js';

if (!/^[a-zA-Z0-9_]+$/.test(database)) throw Error('Nama database tidak valid.');
const db = await mysql.createConnection({ ...settings, multipleStatements: true });
try {
  await db.query('CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', [database]);
  await db.query('USE ??', [database]);
  const script = name => readFile(new URL('../' + name + '.sql', import.meta.url), 'utf8');
  await db.query(await script('schema'));
  await upgrade(db);
  const [[{ count }]] = await db.query('SELECT COUNT(*) AS count FROM users');
  if (!count && process.env.DEMO_SEED === 'true') await db.query(await script('seed'));
  console.log('Basis data siap:', database);
} finally {
  await db.end();
}
