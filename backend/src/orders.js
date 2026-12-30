import { Router } from 'express';
import { audit, one, pool, query, transaction } from './db.js';
import { admin, buyer, role, seller } from './auth.js';
import { field, integer, page, requireThat, saveFile, search, upload } from './validation.js';

export const orders = Router();
export const account = '8800278';
const base = `SELECT o.id,o.number,o.store_id,o.store_name,o.buyer_id,o.address,o.distance_meters,o.route_source,
  o.shipping,o.subtotal,o.total,o.status,o.deadline,o.delivered_at,o.created_at,o.delivery_id,o.stock_restored,
  p.method,p.payment_status,p.reference,p.proof_id,p.rejection,t.reference settlement_ref,
  c.id complaint_id, (o.deadline IS NOT NULL AND o.deadline<=UTC_TIMESTAMP()) overdue,
  (o.delivered_at IS NOT NULL AND o.delivered_at<=UTC_TIMESTAMP()-INTERVAL 48 HOUR) mature
  FROM orders o JOIN payments p ON p.order_id=o.id
  LEFT JOIN complaints c ON c.open_order=o.id LEFT JOIN settlements t ON t.order_id=o.id`;

function scope(user) {
  if (user.role === 'Pembeli') return ['o.buyer_id=?',user.id];
  if (user.role === 'Penjual') return ['o.store_id=?',user.store_id];
  return ['1=1'];
}

const paid = o => ['Terverifikasi','Lunas COD'].includes(o.payment_status);
const uploadDue = o => o.status === 'Menunggu Pembayaran' &&
  ['Menunggu Transfer','Perlu Perbaikan'].includes(o.payment_status);
const canFinish = o => o.status === 'Sudah Diantar' && paid(o) && !o.complaint_id;
const canForce = o => canFinish(o) && o.mature && o.delivery_id;
const canPay = o => o.status === 'Selesai' && o.payment_status === 'Terverifikasi' && !o.settlement_ref && !o.complaint_id;
const expired = o => o.overdue && (o.status === 'Menunggu Konfirmasi' || uploadDue(o));

function actionSql(role) {
  if (role === 'Penjual') return `CASE WHEN c.id IS NULL THEN CASE o.status
    WHEN 'Menunggu Konfirmasi' THEN 'Tinjau Pesanan' WHEN 'Diproses' THEN 'Tandai Dikirim'
    WHEN 'Dikirim' THEN 'Catat Serah Terima' END END`;
  if (role === 'Pembeli') return `CASE
    WHEN o.status='Menunggu Pembayaran' AND p.payment_status IN ('Menunggu Transfer','Perlu Perbaikan')
      AND o.deadline>UTC_TIMESTAMP() THEN 'Unggah Bukti'
    WHEN o.status='Sudah Diantar' AND c.id IS NULL AND p.payment_status IN ('Terverifikasi','Lunas COD')
      THEN 'Konfirmasi Penerimaan' END`;
  return `CASE WHEN c.id IS NOT NULL THEN 'Tinjau Aduan'
    WHEN p.payment_status='Dalam Verifikasi' THEN 'Verifikasi Transfer'
    WHEN p.payment_status='Pengembalian Diproses' THEN 'Catat Pengembalian'
    WHEN o.status='Sudah Diantar' AND o.delivery_id IS NOT NULL AND o.delivered_at<=UTC_TIMESTAMP()-INTERVAL 48 HOUR
      AND p.payment_status IN ('Terverifikasi','Lunas COD') THEN 'Tinjau Penyelesaian'
    WHEN o.status='Selesai' AND p.payment_status='Terverifikasi' AND t.order_id IS NULL THEN 'Catat Pencairan' END`;
}

async function locked(db, id, user) {
  const [condition,...values] = user ? scope(user) : ['1=1'];
  const row = await one(db, base + ' WHERE o.id=? AND ' + condition + ' FOR UPDATE OF o,p', [id,...values]);
  requireThat(row, 'Pesanan tidak ditemukan.',404);
  // Baca ulang relasi setelah antrean kunci untuk melihat keputusan aduan paling baru.
  return one(db, base + ' WHERE o.id=?', [id]);
}

async function change(db, o, user, action, updates = {}, payment = {}, info = {}) {
  if (Object.keys(updates).length) await query(db, 'UPDATE orders SET ? WHERE id=?', [updates,o.id]);
  if (Object.keys(payment).length) await query(db, 'UPDATE payments SET ? WHERE order_id=?', [payment,o.id]);
  Object.assign(o,updates,payment);
  await audit(db,user,action,{ ...info, order:o });
}

async function cancel(db,o,user,reason) {
  const restore = !o.stock_restored && ['Menunggu Konfirmasi','Menunggu Pembayaran','Diproses'].includes(o.status);
  if (restore) {
    await query(db, `UPDATE products p JOIN order_items i ON i.product_id=p.id
      SET p.stock=p.stock+i.quantity WHERE i.order_id=?`,[o.id]);
  }
  if (paid(o)) await query(db, 'INSERT INTO settlements SET ?', [{order_id:o.id,kind:'Pengembalian',amount:o.total}]);
  await change(db,o,user,'Pesanan dibatalkan',{ status:'Dibatalkan', deadline:null, stock_restored:restore },
    {payment_status: paid(o) ? 'Pengembalian Diproses' : 'Dibatalkan'}, {reason});
}

export async function expireOrders() {
  const due = await query(pool, `SELECT o.id FROM orders o JOIN payments p ON p.order_id=o.id
    WHERE o.deadline<=UTC_TIMESTAMP() AND (o.status='Menunggu Konfirmasi' OR
      (o.status='Menunggu Pembayaran' AND p.payment_status IN ('Menunggu Transfer','Perlu Perbaikan')))`);
  for (const {id} of due) {
    await transaction(async db => {
      const o = await locked(db,id);
      if (expired(o)) await cancel(db,o,null,'Melewati batas waktu dua jam.');
    });
  }
}

export function operation(work) {
  return async (req,res) => {
    const outcome = await transaction(async db => {
      const o = await locked(db,integer(req.params.id),req.user);
      if (expired(o)) {
        await cancel(db,o,null,'Melewati batas waktu dua jam.');
        return false;
      }
      await work(db,o,req);
      return true;
    });
    requireThat(outcome, 'Batas waktu terlewati. Pesanan telah dibatalkan.',409);
    res.json({ message:'Transaksi diperbarui.' });
  };
}

export function allowed(ok) {
  requireThat(ok,'Tindakan tidak tersedia. Periksa status pesanan dan aduan terbaru.',409);
}
const reason = req => field(req.body.reason,'Alasan',500);

orders.get('/dashboard',admin,async (req,res) => {
  await expireOrders();
  res.json(await query(pool, 'SELECT status,COUNT(*) count FROM orders GROUP BY status'));
});

orders.get('/orders',async (req,res) => {
  await expireOrders();
  const [condition,...params] = scope(req.user);
  const where = [condition];
  const { status, method, store, date, action } = req.query;
  if (status) { where.push('o.status=?'); params.push(field(status,'Status',40)); }
  if (method) { where.push('p.method=?'); params.push(field(method,'Metode',15)); }
  if (store) { where.push('o.store_name LIKE ?'); params.push(search(store)); }
  if (date) {
    requireThat(/^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)), 'Gunakan tanggal YYYY-MM-DD.');
    where.push('DATE(DATE_ADD(o.created_at,INTERVAL 7 HOUR))=?');
    params.push(date);
  }
  const actionExpr = actionSql(req.user.role);
  if (action === '1') where.push('(' + actionExpr + ') IS NOT NULL');
  const sql = base.replace('SELECT o.id','SELECT (' + actionExpr + ') action, o.id') +
    ' WHERE ' + where.join(' AND ') + ' ORDER BY o.id DESC LIMIT ? OFFSET ?';
  const rows = await query(pool,sql,[...params,...page(req.query)]);
  res.json(rows.map(({address,proof_id,reference,...summary}) => summary));
});

orders.get('/orders/:id',async (req,res) => {
  await expireOrders();
  const id = integer(req.params.id);
  const [condition,...params] = scope(req.user);
  const o = await one(pool,base + ' WHERE o.id=? AND ' + condition,[id,...params]);
  requireThat(o,'Pesanan tidak ditemukan.',404);
  if (req.user.role === 'Penjual') { delete o.proof_id; delete o.reference; }
  if (o.method === 'Transfer' && o.status === 'Menunggu Pembayaran') o.destination = account;
  o.items = await query(pool,'SELECT * FROM order_items WHERE order_id=? ORDER BY product_id',[id]);
  o.history = await query(pool, `SELECT a.action,a.reason,a.order_status,a.payment_status,a.created_at,
    COALESCE(u.role,'Sistem') actor FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id
    WHERE a.order_id=? ORDER BY a.id`,[id]);
  o.complaints = await query(pool, `SELECT c.*,u.role actor FROM complaints c JOIN users u ON u.id=c.user_id
    WHERE order_id=? ORDER BY c.id DESC`,[id]);
  o.can_force = canForce(o) ? 1 : 0;
  o.can_payout = canPay(o) ? 1 : 0;
  res.json(o);
});

orders.post('/orders/:id/cancel',buyer,operation(async (db,o,req) => {
  allowed(o.status === 'Menunggu Konfirmasi');
  await cancel(db,o,req.user,'Dibatalkan pembeli sebelum konfirmasi.');
}));
orders.post('/orders/:id/reject',seller,operation(async (db,o,req) => {
  allowed(o.status === 'Menunggu Konfirmasi');
  await cancel(db,o,req.user,reason(req));
}));
orders.post('/orders/:id/accept',seller,operation(async (db,o,req) => {
  allowed(o.status === 'Menunggu Konfirmasi');
  const cod = o.method === 'COD';
  await change(db,o,req.user,'Penjual menerima pesanan',{
    status:cod ? 'Diproses' : 'Menunggu Pembayaran', deadline:cod ? null : new Date(Date.now()+7200000)
  },{payment_status:cod ? 'Menunggu Penagihan COD' : 'Menunggu Transfer'});
}));
orders.post('/orders/:id/ship',seller,operation(async (db,o,req) => {
  allowed(!o.complaint_id && o.status === 'Diproses');
  requireThat(req.body.checked === true,'Periksa seafood dan kemasan terlebih dahulu.');
  await change(db,o,req.user,'Barang dan kemasan diperiksa. Pesanan dikirim.',{status:'Dikirim'});
}));
orders.post('/orders/:id/deliver',seller,upload,operation(async (db,o,req) => {
  allowed(!o.complaint_id && o.status === 'Dikirim');
  const payment = {};
  if (o.method === 'COD') {
    requireThat(integer(req.body.paid,'Pelunasan',1,Number.MAX_SAFE_INTEGER) === o.total,'Pelunasan COD harus sesuai total.');
    Object.assign(payment,{payment_status:'Lunas COD',paid_at:new Date()});
  }
  const delivery_id = req.file ? await saveFile(db,req.user,req.file,'delivery') : null;
  await change(db,o,req.user,'Serah terima dicatat',{status:'Sudah Diantar',delivered_at:new Date(),delivery_id},
    payment,{attachment:delivery_id});
}));
orders.post('/orders/:id/finish',role('Pembeli','Super Admin'),operation(async (db,o,req) => {
  const force = req.user.role === 'Super Admin';
  allowed(force ? canForce(o) : canFinish(o));
  if (force) requireThat(req.body.checked === true,'Tinjau bukti serah terima.');
  await change(db,o,req.user,'Pesanan diselesaikan',{status:'Selesai'},{},{reason:force ? reason(req) : null});
}));

orders.post('/orders/:id/payments',buyer,upload,operation(async (db,o,req) => {
  allowed(uploadDue(o) && !o.overdue);
  const reference = field(req.body.reference,'Referensi transfer',64).toUpperCase();
  const proof_id = await saveFile(db,req.user,req.file,'payment');
  await change(db,o,req.user,'Bukti transfer diterima',{},{
    payment_status:'Dalam Verifikasi',proof_id,reference,rejection:null
  },{attachment:proof_id});
}));
orders.post('/orders/:id/verify',admin,operation(async (db,o,req) => {
  allowed(o.payment_status === 'Dalam Verifikasi' && o.status === 'Menunggu Pembayaran');
  if (req.body.approve === false) {
    const rejection = reason(req);
    await change(db,o,req.user,'Bukti transfer ditolak',{},{
      payment_status:'Perlu Perbaikan',rejection
    },{reason:rejection});
    if (o.overdue) await cancel(db,o,null,'Batas unggah ulang sudah berakhir.');
    return;
  }
  requireThat(req.body.approve === true, 'Pilih keputusan verifikasi.');
  const match = await one(db, 'SELECT * FROM test_bank_mutations WHERE id=? FOR UPDATE', [integer(req.body.mutation_id)]);
  requireThat(match && match.reference === o.reference && match.amount === o.total && match.destination === account,
    'Referensi, tujuan, atau nominal mutasi tidak cocok.',409);
  requireThat(!await one(db,'SELECT order_id FROM payments WHERE mutation_id=?',[match.id]),'Mutasi sudah terpakai.',409);
  await change(db,o,req.user,'Transfer diverifikasi',{status:'Diproses',deadline:null},
    {payment_status:'Terverifikasi',mutation_id:match.id,paid_at:new Date()},{target:match.reference});
}));

orders.post('/orders/:id/complaints',role('Pembeli','Penjual'),upload,operation(async (db,o,req) => {
  allowed(['Diproses','Dikirim','Sudah Diantar'].includes(o.status) && !o.complaint_id);
  const attachment_id = req.file ? await saveFile(db,req.user,req.file,'complaint') : null;
  const issue = reason(req);
  await query(db,'INSERT INTO complaints SET ?', [{
    reason:issue,notes:field(req.body.notes,'Catatan',2000,true),user_id:req.user.id,order_id:o.id,attachment_id
  }]);
  await audit(db,req.user,'Aduan diajukan',{order:o,reason:issue,attachment:attachment_id});
}));
orders.post('/orders/:id/resolve',admin,operation(async (db,o,req) => {
  allowed(o.complaint_id);
  requireThat(typeof req.body.cancel === 'boolean','Pilih keputusan aduan.');
  const decision = req.body.cancel ? 'Batalkan Pesanan' : 'Lanjutkan Pesanan';
  const resolution = reason(req);
  await query(db,'UPDATE complaints SET decision=?,resolution=?,resolved_at=UTC_TIMESTAMP() WHERE id=?',
    [decision,resolution,o.complaint_id]);
  await audit(db,req.user,decision,{order:o,reason:resolution});
  if (req.body.cancel) await cancel(db,o,req.user,resolution);
}));
orders.post('/orders/:id/refund',admin,operation(async (db,o,req) => {
  allowed(o.payment_status === 'Pengembalian Diproses' && o.status === 'Dibatalkan');
  requireThat(o.method !== 'COD' || req.body.checked === true,'Konfirmasi pengembalian tunai dari penjual.');
  const ref = field(req.body.reference,'Referensi pengembalian',80);
  const result = await query(db, `UPDATE settlements SET reference=?,settled_at=UTC_TIMESTAMP()
    WHERE order_id=? AND kind='Pengembalian' AND reference IS NULL`,[ref,o.id]);
  allowed(result.affectedRows);
  await change(db,o,req.user,'Pengembalian dana dicatat',{}, {payment_status:'Dikembalikan'},{target:ref});
}));
orders.post('/orders/:id/payout',admin,operation(async (db,o,req) => {
  allowed(canPay(o));
  const reference = field(req.body.reference,'Referensi pencairan',80);
  await query(db,'INSERT INTO settlements SET ?', [{
    order_id:o.id,kind:'Pencairan',amount:o.total,reference,settled_at:new Date()
  }]);
  await audit(db,req.user,'Pencairan dana simulasi',{order:o,target:reference});
}));

orders.get('/files/:id',async (req,res) => {
  const id = integer(req.params.id);
  const meta = await one(pool,'SELECT kind,owner_id,mime FROM uploads WHERE id=?',[id]);
  requireThat(meta,'Berkas tidak ditemukan.',404);
  if (req.user.role !== 'Super Admin' && meta.owner_id !== req.user.id && meta.kind !== 'product') {
    const [condition,...params] = scope(req.user);
    const access = await one(pool, `SELECT o.id FROM orders o LEFT JOIN complaints c ON o.id=c.order_id
      WHERE (o.delivery_id=? OR c.attachment_id=?) AND ` + condition, [id,id,...params]);
    requireThat(access,'Berkas hanya untuk pihak terkait.',403);
  }
  const file = await one(pool,'SELECT bytes FROM uploads WHERE id=?',[id]);
  res.set('Cache-Control','private, no-store').type(meta.mime).send(file.bytes);
});
