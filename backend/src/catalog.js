import { Router } from 'express';
import { buyer, seller } from './auth.js';
import { one, pool, query, transaction } from './db.js';
import { choice, field, flag, integer, page, requireThat, saveFile, search, upload } from './validation.js';

export const catalog = Router();
export const productSql = `SELECT p.*,c.name category,s.name store_name,s.status store_status,
  EXISTS(SELECT 1 FROM order_items i WHERE i.product_id=p.id) ordered
  FROM products p JOIN categories c ON c.id=p.category_id JOIN stores s ON s.id=p.store_id`;

catalog.get('/products', async (req, res) => {
  const { q, category, freshness, low } = req.query;
  const own = req.user.role === 'Penjual';
  const where = [own ? 'p.store_id=?' : "p.active=1 AND s.status='Aktif'"];
  const params = own ? [req.user.store_id] : [];
  if (q) {
    where.push('(p.name LIKE ? OR c.name LIKE ?)');
    params.push(search(q),search(q));
  }
  if (category) { where.push('p.category_id=?'); params.push(integer(category)); }
  if (freshness) { where.push('p.freshness=?'); params.push(field(freshness,'Kondisi',12)); }
  if (low === '1') where.push('p.active=1 AND p.stock BETWEEN 1 AND 3');
  const sql = productSql + ' WHERE ' + where.join(' AND ') + ' ORDER BY p.active DESC,p.id DESC LIMIT ? OFFSET ?';
  res.json(await query(pool, sql, [...params, ...page(req.query)]));
});

catalog.get('/products/:id', async (req, res) => {
  const p = await one(pool, productSql + ' WHERE p.id=?', [integer(req.params.id)]);
  const allowed = req.user.role === 'Penjual' ? p?.store_id === req.user.store_id : p?.active && p.store_status === 'Aktif';
  requireThat(allowed, 'Produk tidak tersedia.', 404);
  res.json(p);
});

async function saveProduct(req, res) {
  const b = req.body;
  const id = req.params.id ? integer(req.params.id) : null;
  const data = {
    name: field(b.name,'Nama produk',120), freshness: choice(b.freshness,['Hidup','Segar','Beku'],'kondisi'),
    grade: field(b.grade,'Ukuran',60,true), grams: integer(b.grams,'Berat',1,1000000),
    stock: integer(b.stock,'Stok',0,1000000), category_id: integer(b.category_id,'Kategori'),
    description: field(b.description,'Deskripsi',2000), price: integer(b.price,'Harga',1,100000000),
    active: flag(b.active ?? true), store_id: req.user.store_id
  };
  await transaction(async db => {
    const store = await one(db, 'SELECT status FROM stores WHERE id=? FOR UPDATE', [data.store_id]);
    requireThat(store.status === 'Aktif', 'Toko harus aktif untuk mengelola produk.', 403);
    if (id) {
      const old = await ownProduct(db, req);
      requireThat(integer(b.previous_stock,'Stok awal',0,1000000) === old.stock,
        'Stok berubah. Muat ulang produk sebelum menyimpan.', 409);
    }
    if (req.file || !id) data.photo_id = await saveFile(db,req.user,req.file,'product');
    if (id) await query(db, 'UPDATE products SET ? WHERE id=?', [data,id]);
    else await query(db, 'INSERT INTO products SET ?', [data]);
  });
  res.json({ message: 'Produk tersimpan.' });
}
catalog.post('/products', seller, upload, saveProduct);
catalog.put('/products/:id', seller, upload, saveProduct);

async function ownProduct(db, req) {
  const p = await one(db, 'SELECT * FROM products WHERE id=? AND store_id=? FOR UPDATE',
    [integer(req.params.id),req.user.store_id]);
  requireThat(p, 'Produk toko tidak ditemukan.', 404);
  return p;
}

catalog.patch('/products/:id', seller, async (req, res) => {
  await transaction(async db => {
    const store = await one(db, 'SELECT status FROM stores WHERE id=? FOR UPDATE', [req.user.store_id]);
    requireThat(store.status === 'Aktif','Toko belum aktif.',403);
    const p = await ownProduct(db, req);
    if (req.body.active !== undefined) {
      await query(db,'UPDATE products SET active=? WHERE id=?',[flag(req.body.active),p.id]);
    } else {
      requireThat(p.stock === integer(req.body.previous_stock,'Stok awal',0,1000000),'Stok sudah berubah. Segarkan daftar.',409);
      await query(db,'UPDATE products SET stock=? WHERE id=?',[integer(req.body.stock,'Stok',0,1000000),p.id]);
    }
  });
  res.json({ message: 'Produk diperbarui.' });
});
catalog.delete('/products/:id', seller, async (req, res) => {
  requireThat(req.user.status === 'Aktif','Toko belum aktif.',403);
  await transaction(async db => {
    const p = await ownProduct(db, req);
    await query(db, 'DELETE FROM products WHERE id=?', [p.id]);
  });
  res.json({ message: 'Produk dihapus.' });
});

export const cartSql = `SELECT p.id,p.name,p.grade,p.price,p.freshness,p.grams,p.photo_id,p.sample_photo,
  p.stock,p.store_id,p.active,s.name store_name,s.status store_status,i.quantity
  FROM cart_items i JOIN products p ON p.id=i.product_id JOIN stores s ON p.store_id=s.id
  WHERE i.buyer_id=?`;
catalog.get('/cart', buyer, async (req, res) => {
  res.json(await query(pool, cartSql + ' AND p.name LIKE ? ORDER BY p.store_id,p.id', [req.user.id,search(req.query.q)]));
});

export async function lockBuyer(db, uid) {
  await one(db, 'SELECT id FROM users WHERE id=? FOR UPDATE', [uid]);
}

async function changeCart(req, res) {
  const id = integer(req.params.id ?? req.body.product_id);
  const uid = req.user.id;
  await transaction(async db => {
    await lockBuyer(db, uid);
    const old = await one(db,'SELECT quantity FROM cart_items WHERE product_id=? AND buyer_id=?',[id,uid]);
    if (req.method !== 'POST') requireThat(old,'Item sudah tidak ada di keranjang.',404);
    if (req.method === 'DELETE') return query(db,'DELETE FROM cart_items WHERE product_id=? AND buyer_id=?',[id,uid]);
    const quantity = integer(req.body.quantity,'Jumlah') + (req.method === 'POST' ? old?.quantity || 0 : 0);
    const p = await one(db, `SELECT p.stock,p.active,s.status FROM products p JOIN stores s ON p.store_id=s.id
      WHERE p.id=? FOR UPDATE`, [id]);
    requireThat(p?.active && p.status === 'Aktif' && quantity <= p.stock, 'Produk tidak tersedia atau jumlah melebihi stok.',409);
    await query(db, `INSERT INTO cart_items (product_id,buyer_id,quantity) VALUES (?,?,?)
      ON DUPLICATE KEY UPDATE quantity=?`,[id,uid,quantity,quantity]);
  });
  res.json({ message: 'Keranjang diperbarui.' });
}
catalog.post('/cart', buyer, changeCart);
catalog.put('/cart/:id', buyer, changeCart);
catalog.delete('/cart/:id', buyer, changeCart);
