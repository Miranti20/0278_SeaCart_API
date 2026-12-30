import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { auth, session } from './auth.js';
import { management } from './administration.js';
import { catalog } from './catalog.js';
import { checkout } from './checkout.js';
import { orders } from './orders.js';
import { pool } from './db.js';

export const app = express();
app.disable('x-powered-by');
app.use(helmet(), express.json({ limit:'64kb' }));
app.get('/api/health', async (req,res) => {
  await pool.query('SELECT 1 FROM users LIMIT 1');
  res.json({ message:'SeaCart siap.' });
});
app.use((req,res,next) => {
  req.body ??= {};
  next();
});
app.use('/api/auth',auth);
app.use('/api',session,management,catalog,checkout,orders);
app.use((req,res) => res.status(404).json({message:'Alamat layanan tidak ditemukan.'}));
app.use((error,req,res,next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError || error.type === 'entity.too.large') {
    return res.status(422).json({message:'Unggah satu berkas JPG, PNG, atau PDF maksimal 5 MB.'});
  }
  if (error.type === 'entity.parse.failed') return res.status(422).json({message:'Format data tidak valid.'});
  const conflicts = {
    ER_DUP_ENTRY:'Data atau referensi sudah digunakan.',
    ER_ROW_IS_REFERENCED_2:'Data masih dipakai. Arsipkan produk atau lepaskan rujukannya.',
    ER_NO_REFERENCED_ROW_2:'Data terkait sudah berubah. Muat ulang halaman.',
    ER_LOCK_DEADLOCK:'Transaksi lain sedang berjalan. Coba lagi.',
    ER_LOCK_WAIT_TIMEOUT:'Antrean transaksi penuh. Coba lagi.'
  };
  if (conflicts[error.code]) return res.status(409).json({ message:conflicts[error.code] });
  if (error.status && error.status < 500) return res.status(error.status).json({message:error.message});
  if (error.status === 503) return res.status(503).json({message:error.message});
  console.error('Permintaan gagal', error.code || error.name);
  res.status(500).json({message:'Gangguan pada server. Coba lagi.'});
});
