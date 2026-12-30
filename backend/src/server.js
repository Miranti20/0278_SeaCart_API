import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { app } from './app.js';
import { pool } from './db.js';
import { expireOrders } from './orders.js';
import { prepareTLS } from './tls.js';

const tls = process.env.HTTPS_CERT && process.env.HTTPS_KEY
  ? {cert: readFileSync(process.env.HTTPS_CERT), key: readFileSync(process.env.HTTPS_KEY), minVersion:'TLSv1.2'}
  : await prepareTLS();
await expireOrders();
const timer = setInterval(() => expireOrders().catch(error => console.error('Pemeriksaan tenggat gagal',error.code)),60000);
const port = Number(process.env.PORT || 3000);
const server = createServer(tls,app);
server.listen(port,'127.0.0.1',() => {
  console.log('SeaCart siap. HTTPS aktif di port',port);
  console.log('Biarkan jendela terbuka. Buka folder android di Android Studio, pilih emulator, lalu klik Run.');
});
function shutdown() {
  clearInterval(timer);
  server.close(() => pool.end());
}
process.once('SIGTERM',shutdown);
process.once('SIGINT',shutdown);
