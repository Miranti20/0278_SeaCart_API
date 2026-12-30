import { Router } from 'express';
import { admin, buyer, seller } from './auth.js';
import { audit, one, pool, query, transaction } from './db.js';
import { field, choice, flag, integer, page, point, requireThat, search } from './validation.js';

export const management = Router();
management.get('/me', (req, res) => res.json(req.user));

management.get('/stores', admin, async (req, res) => {
  res.json(await query(pool, `SELECT s.*, u.email, u.name owner FROM stores s JOIN users u ON s.user_id=u.id
    WHERE s.name LIKE ? ORDER BY s.status='Menunggu Verifikasi' DESC, s.id`, [search(req.query.q)]));
});
management.patch('/stores/:id', admin, async (req, res) => {
  const id = integer(req.params.id);
  const status = choice(req.body.status, ['Aktif','Ditolak','Ditangguhkan'], 'status');
  const reason = field(req.body.reason, 'Alasan', 500);
  await transaction(async db => {
    const store = await one(db, 'SELECT * FROM stores WHERE id=? FOR UPDATE', [id]);
    requireThat(store, 'Toko tidak ditemukan.', 404);
    const valid = status === 'Aktif' ? store.status !== 'Aktif' :
      status === 'Ditolak' ? store.status === 'Menunggu Verifikasi' : store.status === 'Aktif';
    requireThat(valid, 'Status toko sudah berubah. Muat ulang daftar.', 409);
    await query(db, 'UPDATE stores SET status=?,reason=? WHERE id=?', [status,reason,id]);
    await audit(db, req.user, 'Status toko menjadi ' + status, { reason, target: 'Toko #' + id });
  });
  res.json({ message: 'Status toko diperbarui.' });
});
management.put('/store', seller, async (req, res) => {
  const update = { name: field(req.body.name, 'Nama toko', 120), ...point(req.body) };
  await query(pool, 'UPDATE stores SET ? WHERE user_id=?', [update, req.user.id]);
  res.json({ message: 'Titik pengiriman dan profil toko disimpan.' });
});
management.get('/payouts', seller, async (req, res) => {
  res.json(await query(pool, `SELECT o.number,t.* FROM settlements t JOIN orders o ON o.id=t.order_id
    WHERE o.store_id=? AND t.kind='Pencairan' ORDER BY t.settled_at DESC LIMIT ? OFFSET ?`,
  [req.user.store_id, ...page(req.query)]));
});

function region(body) {
  return { city: field(body.city, 'Kota atau kabupaten', 80), district: field(body.district, 'Kecamatan', 80) };
}

for (const [path, table] of [['/categories','categories'],['/zones','shipping_zones']]) {
  const category = table === 'categories';
  management.get(path, async (req, res) => {
    if (!category) requireThat(req.user.role === 'Super Admin', 'Akses zona terbatas.', 403);
    const keyword = search(req.query.q);
    const rows = category ? await query(pool, 'SELECT * FROM categories WHERE name LIKE ? OR description LIKE ? ORDER BY name', [keyword,keyword]) :
      await query(pool, 'SELECT * FROM shipping_zones WHERE city LIKE ? OR district LIKE ? ORDER BY city,district', [keyword, keyword]);
    res.json(rows);
  });
  async function change(req, res) {
    const id = req.params.id ? integer(req.params.id) : null;
    const action = { POST: 'Tambah', PUT: 'Ubah', DELETE: 'Hapus' }[req.method];
    await transaction(async db => {
      if (id) requireThat(await one(db, 'SELECT id FROM ?? WHERE id=? FOR UPDATE', [table,id]), 'Data tidak ditemukan.', 404);
      let target = id;
      if (req.method === 'DELETE') {
        await query(db, 'DELETE FROM ?? WHERE id=?', [table,id]);
      } else {
        const data = category ? {
          name: field(req.body.name,'Nama kategori',90),
          description: field(req.body.description,'Deskripsi kategori',500)
        } :
          { ...region(req.body), active: flag(req.body.active), cod: flag(req.body.cod) };
        if (id) await query(db, 'UPDATE ?? SET ? WHERE id=?', [table,data,id]);
        else target = (await query(db, 'INSERT INTO ?? SET ?', [table,data])).insertId;
      }
      await audit(db, req.user, action + (category ? ' kategori' : ' zona'), { target: '#' + target });
    });
    res.json({ message: action + ' data berhasil.' });
  }
  management.post(path, admin, change);
  management.put(path + '/:id', admin, change);
  management.delete(path + '/:id', admin, change);
}

management.get('/addresses', buyer, async (req, res) => {
  const key = search(req.query.q);
  res.json(await query(pool, `SELECT * FROM addresses WHERE buyer_id=? AND (label LIKE ? OR district LIKE ?)
    ORDER BY is_primary DESC,id DESC`, [req.user.id,key,key]));
});

async function addressChange(req, res) {
  const id = req.params.id ? integer(req.params.id) : null;
  const uid = req.user.id;
  await transaction(async db => {
    await one(db, 'SELECT id FROM users WHERE id=? FOR UPDATE', [uid]);
    if (id) requireThat(await one(db, 'SELECT id FROM addresses WHERE buyer_id=? AND id=?', [uid,id]),
      'Alamat tidak ditemukan.', 404);
    if (req.method === 'DELETE') return query(db, 'DELETE FROM addresses WHERE id=? AND buyer_id=?', [id,uid]);
    const primary = req.method === 'PATCH' || flag(req.body.is_primary ?? false);
    if (primary) await query(db, 'UPDATE addresses SET is_primary=0 WHERE buyer_id=?', [uid]);
    if (req.method === 'PATCH') return query(db, 'UPDATE addresses SET is_primary=1 WHERE id=?', [id]);
    const data = {
      label: field(req.body.label,'Label',70), recipient: field(req.body.recipient,'Nama penerima'),
      phone: field(req.body.phone, 'Nomor telepon',20), ...region(req.body),
      street: field(req.body.street,'Alamat lengkap',350), ...point(req.body), is_primary: primary, buyer_id: uid
    };
    requireThat(/^\+?[0-9]{8,15}$/.test(data.phone), 'Nomor telepon harus 8–15 digit.');
    if (id) await query(db, 'UPDATE addresses SET ? WHERE id=?', [data,id]);
    else await query(db, 'INSERT INTO addresses SET ?', [data]);
  });
  res.json({ message: req.method === 'DELETE' ? 'Alamat dihapus.' : 'Alamat tersimpan.' });
}
management.post('/addresses', buyer, addressChange);
management.put('/addresses/:id', buyer, addressChange);
management.patch('/addresses/:id/primary', buyer, addressChange);
management.delete('/addresses/:id', buyer, addressChange);

management.get('/audit', admin, async (req, res) => {
  res.json(await query(pool, `SELECT a.*,COALESCE(u.name,'Sistem') actor,o.number FROM audit_logs a
    LEFT JOIN users u ON u.id=a.user_id LEFT JOIN orders o ON a.order_id=o.id
    ORDER BY a.id DESC LIMIT ? OFFSET ?`, page(req.query)));
});
management.get('/mutations', admin, async (req, res) => {
  res.json(await query(pool, `SELECT m.*, p.order_id FROM test_bank_mutations m
    LEFT JOIN payments p ON p.mutation_id=m.id ORDER BY m.id`));
});
