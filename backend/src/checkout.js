import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { audit, one, pool, query, transaction } from './db.js';
import { buyer } from './auth.js';
import { cartSql, lockBuyer } from './catalog.js';
import { route, shippingFee } from './shipping.js';
import { choice, field, integer, requireThat } from './validation.js';

export const checkout = Router();
const fingerprint = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const changed = 'Harga, alamat, isi keranjang atau ongkir berubah. Periksa total terbaru.';

async function endpoints(db, uid, order, lock = '') {
  const store = await one(db, 'SELECT id,name,latitude,longitude,status FROM stores WHERE id=?' + lock, [order.store_id]);
  requireThat(store?.status === 'Aktif', 'Toko tidak dapat menerima pesanan.', 409);
  const address = await one(db, 'SELECT * FROM addresses WHERE id=? AND buyer_id=?' + lock, [order.address_id, uid]);
  requireThat(address, 'Pilih kembali alamat pengantaran.', 422);
  const zone = await one(db, 'SELECT * FROM shipping_zones WHERE city=? AND district=? AND active=1' + lock,
    [address.city,address.district]);
  requireThat(zone, 'Alamat di luar zona aktif. Pilih alamat lain.');
  return { store, address, zone };
}

async function calculate(db, uid, points, distance, lock = '') {
  const { store, address, zone } = points;
  const items = await query(db, cartSql + ' AND p.store_id=? ORDER BY p.id' + lock, [uid,store.id]);
  requireThat(items.length, 'Keranjang toko kosong. Periksa pesanan Anda.',409);
  for (const p of items) {
    requireThat(p.active && p.stock >= p.quantity, 'Stok ' + p.name + ' tidak mencukupi. Perbarui keranjang.',409);
  }
  const subtotal = items.reduce((sum,p) => sum + p.price * p.quantity,0);
  const shipping = shippingFee(distance.distance_meters);
  const quote_token = fingerprint([points,distance,items.map(p => [p.id,p.quantity,p.price,p.grams,p.freshness,p.name,p.grade])]);
  return { address, zone, items, subtotal, shipping, total: subtotal + shipping, ...distance, quote_token };
}

function target(body) {
  return { store_id: integer(body.store_id,'Toko'), address_id: integer(body.address_id,'Alamat') };
}

checkout.post('/orders/quote', buyer, async (req, res) => {
  const points = await endpoints(pool,req.user.id,target(req.body));
  const distance = await route(points.store,points.address);
  res.json(await calculate(pool,req.user.id,points,distance));
});

checkout.post('/orders', buyer, async (req, res) => {
  const uid = req.user.id;
  const key = field(req.get('Idempotency-Key'),'Kunci permintaan',100);
  const order = target(req.body);
  const method = choice(req.body.method,['COD','Transfer'],'metode pembayaran');
  const token = field(req.body.quote_token,'Ringkasan pesanan',64);
  const hash = fingerprint([order,method,token]);
  const previous = async db => {
    const saved = await one(db, 'SELECT id,number,request_hash FROM orders WHERE buyer_id=? AND request_key=?', [uid,key]);
    if (!saved) return null;
    requireThat(saved.request_hash === hash, 'Kunci checkout sudah digunakan dengan rincian berbeda.',409);
    return { id: saved.id, number: saved.number };
  };
  const saved = await previous(pool);
  if (saved) return res.json(saved);

  // Panggil perutean sebelum memegang kunci baris. Periksa ulang kedua titik saat menyimpan.
  const points = await endpoints(pool,uid,order);
  const distance = await route(points.store,points.address);
  const result = await transaction(async db => {
    await lockBuyer(db,uid);
    const replay = await previous(db);
    if (replay) return replay;
    const current = await endpoints(db,uid,order,' FOR SHARE');
    requireThat(fingerprint(points) === fingerprint(current),changed,409);
    requireThat(method !== 'COD' || current.zone.cod, 'COD tidak tersedia di zona ini.');
    const quote = await calculate(db,uid,current,distance,' FOR UPDATE OF p');
    requireThat(quote.quote_token === token,changed,409);
    const number = 'SC-' + randomUUID().replaceAll('-','').slice(0,16).toUpperCase();
    const status = 'Menunggu Konfirmasi';
    const created = await query(db, 'INSERT INTO orders SET ?, deadline=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 2 HOUR)', [{
      number, buyer_id: uid, store_id: order.store_id, store_name: current.store.name,
      request_key: key, request_hash: hash, address: JSON.stringify(current.address), zone: JSON.stringify(current.zone),
      ...distance, shipping: quote.shipping, subtotal: quote.subtotal, total: quote.total, status
    }]);
    const id = created.insertId;
    for (const p of quote.items) {
      const reserved = await query(db, 'UPDATE products SET stock=stock-? WHERE id=? AND stock>=?', [p.quantity,p.id,p.quantity]);
      requireThat(reserved.affectedRows === 1,'Stok berubah. Periksa keranjang.',409);
      await query(db, 'INSERT INTO order_items SET ?', [{
        order_id: id, product_id: p.id, name: p.name, grade: p.grade, freshness: p.freshness,
        grams: p.grams, price: p.price, quantity: p.quantity
      }]);
    }
    await query(db, 'DELETE FROM cart_items WHERE buyer_id=? AND product_id IN (?)', [uid,quote.items.map(p => p.id)]);
    await query(db, 'INSERT INTO payments SET ?', [{ order_id: id, method, payment_status: 'Belum Dibayar' }]);
    await audit(db,req.user,'Pesanan dibuat',{ order: { id, status, payment_status:'Belum Dibayar' } });
    return { id, number };
  });
  res.status(201).json(result);
});

checkout.post('/orders/:id/reorder', buyer, async (req, res) => {
  const uid = req.user.id;
  const id = integer(req.params.id);
  const notes = await transaction(async db => {
    await lockBuyer(db,uid);
    const order = await one(db, "SELECT id FROM orders WHERE id=? AND buyer_id=? AND status='Selesai'", [id,uid]);
    requireThat(order,'Pesanan selesai tidak ditemukan.',404);
    const items = await query(db, `SELECT i.*,p.price now_price,p.stock,p.active,s.status,c.quantity existing
      FROM order_items i JOIN products p ON p.id=i.product_id JOIN stores s ON s.id=p.store_id
      LEFT JOIN cart_items c ON c.product_id=p.id AND c.buyer_id=?
      WHERE i.order_id=? ORDER BY p.id FOR UPDATE OF p`, [uid,id]);
    const report = [];
    for (const p of items) {
      const quantity = p.quantity + (p.existing || 0);
      if (!p.active || p.status !== 'Aktif') report.push(p.name + ' dilewati karena tidak aktif.');
      else if (quantity > p.stock) report.push(p.name + ' dilewati karena stok tidak cukup.');
      else {
        await query(db, `INSERT INTO cart_items (buyer_id,product_id,quantity) VALUES (?,?,?)
          ON DUPLICATE KEY UPDATE quantity=?`, [uid,p.product_id,quantity,quantity]);
        report.push(p.name + (p.price !== p.now_price ? ' ditambahkan dengan harga baru Rp' + p.now_price.toLocaleString('id-ID') + '.' : ' ditambahkan.'));
      }
    }
    return report;
  });
  res.json({ message: notes.join('\n') });
});
