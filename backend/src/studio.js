// Menjalankan instalasi MySQL 8.0 dengan data milik SeaCart di profil pengguna.
// Tidak membaca my.ini layanan lain atau mengubah akun pada layanan tersebut.
import { local, prepareTLS } from './tls.js';
import { join, resolve, dirname } from 'node:path';
import { existsSync, readFileSync, mkdirSync, writeFileSync, unlinkSync, realpathSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from 'node:net';
import mysql from 'mysql2/promise';

const host = '127.0.0.1';
const port = 3307;
const windows = process.platform === 'win32';
const data = join(local,'mysql80');
const credentials = join(local,'studio.json');
const log = join(local,'mysql80.log');
const key = join(data,'public_key.pem');
const secret = () => randomBytes(32).toString('hex');
let stage = 'Pemeriksaan port API';
let engine;
let shutdown;
async function free(n) {
  const check = createServer();
  try {
    check.listen(n,host);
    await once(check,'listening');
    return true;
  } catch (err) {
    if (err.code === 'EADDRINUSE') return false;
    throw err;
  } finally { check.close(); }
}
function locate() {
  const candidates = [process.env.MYSQLD];
  if (windows) {
    for (const root of [process.env.ProgramW6432,process.env.ProgramFiles,'C:/Program Files'].filter(Boolean)) {
      candidates.push(join(root,'MySQL','MySQL Server 8.0','bin','mysqld.exe'));
    }
    try {
      const svc = execFileSync('sc.exe',['qc','MySQL80'],{encoding:'utf8',windowsHide:true});
      const path = svc.match(/([A-Za-z]:[^"\r\n]+?mysqld\.exe)/i)?.[1];
      if (path) candidates.push(path);
    } catch { /* Jika tidak ada layanan, gunakan folder instalasi. */ }
  }
  const exe = candidates.find(x => x && existsSync(x));
  if (!exe) throw Error('mysqld.exe tidak ditemukan pada instalasi MySQL Server 8.0 atau layanan MySQL80. Lihat README.');
  const version = execFileSync(exe,['--no-defaults','--version'],{encoding:'utf8',windowsHide:true});
  if (!/\b8\.0\.\d+/.test(version) || /MariaDB/i.test(version)) throw Error('Diperlukan MySQL Server 8.0.');
  return exe;
}

async function start() {
  if (!(await free(3000))) throw Error('Port 3000 sedang dipakai. Tutup server SeaCart lama lalu ulangi.');
  stage = 'Pencarian mysqld.exe';
  const exe = locate();
  console.log('[1/3] MySQL Server 8.0 ditemukan.');
  stage = 'Pembuatan sertifikat HTTPS';
  if (!existsSync(local)) mkdirSync(local,{recursive:true,mode:0o700});
  await prepareTLS();
  console.log('[2/3] Sertifikat HTTPS siap.');
  stage = 'Penyiapan data MySQL di profil Windows';
  const base = dirname(dirname(exe));
  const args = ['--no-defaults','--basedir='+base,'--datadir='+data,'--log-error='+log,'--bind-address='+host,
    '--port='+port,'--mysqlx=0','--secure-file-priv=NULL','--pid-file='+join(local,'mysqld.pid'),
    '--skip-log-bin','--innodb-buffer-pool-size=96M','--max-connections=35'];
  if (!windows) args.push('--socket=');
  const vacant = await free(port);
  if (!existsSync(credentials)) {
    if (!vacant) throw Error('Port 3307 sedang digunakan. Hentikan pemakainya sebelum membuka SeaCart.');
    if (existsSync(data)) throw Error('Data lokal sudah ada tanpa konfigurasi. Simpan salinan dan periksa README.');

    writeFileSync(credentials,JSON.stringify({password:secret(),stop:secret(),jwt:secret()}),{mode:0o600,flag:'wx'});
  }
  const creds = JSON.parse(readFileSync(credentials,'utf8'));
  if (![creds.password,creds.stop,creds.jwt].every(v => /^[a-f0-9]{64}$/.test(v))) throw Error('Pengaturan lokal rusak.');
  const init = join(local,'first.sql');
  if (!existsSync(data)) {
    console.log('Menyiapkan database SeaCart di MySQL 8.0. Tunggu sebentar...');
    writeFileSync(init,[
      "CREATE DATABASE IF NOT EXISTS seacart CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
      "CREATE USER IF NOT EXISTS 'seacart'@'localhost' IDENTIFIED BY '"+creds.password+"';",
      "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON seacart.* TO 'seacart'@'localhost';",
      "CREATE USER IF NOT EXISTS 'sc_stop'@'localhost' IDENTIFIED BY '"+creds.stop+"';",
      "GRANT SHUTDOWN ON *.* TO 'sc_stop'@'localhost';"
    ].join('\n')+'\n',{mode:0o600});
    execFileSync(exe,[...args,'--initialize'],{windowsHide:true,stdio:'ignore'});
  }
  stage = 'Menjalankan mysqld.exe di port 3307';
  if (vacant) {
    if (existsSync(init)) args.push('--init-file='+init);
    engine = spawn(exe,args,{windowsHide:true,stdio:'ignore'});
    await once(engine,'spawn');
  }
  const connection = {host,port,user:'seacart',password:creds.password,connectTimeout:1500};
  for (let i=0; i<120; i++) {
    if (engine && engine.exitCode !== null) throw Error('MySQL 8.0 berhenti. Periksa log di '+log);
    try {
      if (!existsSync(key)) throw Object.assign(Error('Menunggu kunci MySQL'),{code:'ECONNREFUSED'});
      connection.serverPublicKey = readFileSync(key,'utf8');
      const db = await mysql.createConnection(connection);
      try {
        const [[row]] = await db.query('SELECT @@datadir AS folder, VERSION() AS version');
        if (realpathSync(resolve(row.folder)) !== realpathSync(data) || !row.version.startsWith('8.0.'))
          throw Error('Port 3307 tidak menunjuk ke data SeaCart.');
        console.log('MySQL '+row.version+' siap di port '+port+'.');
        shutdown = async () => {
          const stop = await mysql.createConnection({...connection,user:'sc_stop',password:creds.stop});
          try { await stop.query('SHUTDOWN'); } finally { stop.destroy(); }
        };
      } finally { await db.end(); }
      break;
    } catch (err) {
      if (!vacant) throw Error('Port 3307 sudah digunakan oleh server lain. Tidak ada data yang diubah.');
      if (!['ECONNREFUSED','ECONNRESET','ETIMEDOUT'].includes(err.code) || i===119) throw err;
      await sleep(500);
    }
  }
  if (existsSync(init)) unlinkSync(init);
  Object.assign(process.env,{DB_HOST:host,DB_PORT:String(port),DB_USER:connection.user,DB_PASSWORD:creds.password,
    DB_NAME:'seacart',DB_PUBLIC_KEY:key,PORT:'3000',JWT_SECRET:creds.jwt,DEMO_SEED:'true',
    NODE_ENV:'development',HTTPS_CERT:'',HTTPS_KEY:'',ROUTE_TIMEOUT_MS:'10000'});
  console.log('[3/3] Koneksi database siap.');
  stage = 'Membaca schema.sql dan seed.sql';
  await import('./init.js');
  stage = 'Menjalankan API HTTPS';
  await import('./server.js');
  const end = () => shutdown().catch(() => {});
  process.once('SIGINT',end);
  process.once('SIGTERM',end);
}
start().catch(async err => {
  const issue = {
    ER_ACCESS_DENIED_ERROR: 'Akun khusus SeaCart belum dapat masuk. Periksa log MySQL SeaCart di folder profil.',
    ENOENT: 'Program pendukung atau berkas lokal belum ditemukan.',
    PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED: 'Kunci publik MySQL lokal belum terbaca. Buka ulang peluncur.',
    EACCES: 'Folder tidak bisa ditulis. Ekstrak proyek ke folder pribadi.',
    EADDRINUSE: 'Port sedang dipakai. Tutup jendela server SeaCart yang lama.'
  };
  console.error('Tahap gagal - '+stage);
  console.error('SeaCart belum berjalan.',issue[err.code] || err.code ||
    (err.message.length < 210 ? err.message : 'Periksa konfigurasi MySQL.'));
  if (err.path) console.error('Lokasi yang diperiksa:',err.path);
  if (shutdown) await shutdown().catch(()=>{});
  else if (engine) engine.kill();
  process.exitCode = 1;
});
