// Migrasi aditif untuk instalasi awal SeaCart. Riwayat audit asli tetap utuh.
export async function upgrade(db) {
  const [description] = await db.query("SHOW COLUMNS FROM categories LIKE 'description'");
  if (!description.length) await db.query("ALTER TABLE categories ADD description VARCHAR(500) NOT NULL DEFAULT ''");
  const [[status]] = await db.query("SHOW COLUMNS FROM payments LIKE 'payment_status'");
  if (!status.Type.includes("'Dibatalkan'")) {
    await db.query(`ALTER TABLE payments MODIFY payment_status
      ENUM('Belum Dibayar','Menunggu Penagihan COD','Lunas COD','Menunggu Transfer','Dalam Verifikasi',
           'Perlu Perbaikan','Terverifikasi','Pengembalian Diproses','Dikembalikan','Dibatalkan') NOT NULL`);
  }
  await db.query(`UPDATE payments p JOIN orders o ON o.id=p.order_id SET p.payment_status='Dibatalkan'
    WHERE o.status='Dibatalkan' AND p.payment_status='Belum Dibayar' AND p.paid_at IS NULL`);
}
