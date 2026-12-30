import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import 'dotenv/config';

// Selalu pakai skema acak agar pengujian tidak menyentuh data aplikasi.
const database = 'seacart_test_' + randomUUID().replaceAll('-','');

process.env.NODE_ENV = 'test';
process.env.DB_NAME = database;
process.env.JWT_SECRET = randomUUID();
process.env.DEMO_ROUTE = '1999';
const { settings } = await import('../src/db.js');
const root = await mysql.createConnection({...settings,multipleStatements:true});
let server, api, db, operator, seller, ayu, bima, pending;
const proof = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')],{type:'image/png'});

async function call(token, method, path, body, code=200, key) {
  const form = body instanceof FormData;
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (!form) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const result = await fetch(api + path,{method,headers,body:form ? body : JSON.stringify(body)});
  const data = result.headers.get('content-type').includes('application/json') ? await result.json() : await result.arrayBuffer();
  if (code) assert.equal(result.status,code,method + ' ' + path + ' ' + JSON.stringify(data));
  return { ...data, code:result.status, raw:data };
}
async function login(name) {
  return call(null,'POST','auth/login',{email:name+'@seacart.test',password:'SeaCart!2026'});
}
function file(fields, blob=proof) {
  const form = new FormData();
  for (const [key,value] of Object.entries(fields)) form.append(key,value);
  form.append('file',blob,'bukti.png');
  return form;
}
const post = (token,id,action,body={},code=200) => call(token,'POST','orders/'+id+'/'+action,body,code);
const detail = (token,id,code=200) => call(token,'GET','orders/'+id,undefined,code);
async function prepare(user,product=1,method='COD') {
  await call(user,'POST','cart',{product_id:product,quantity:1});
  const data = {store_id:1,address_id:user === ayu ? 1 : 3,method};
  const quote = await call(user,'POST','orders/quote',data);
  return {...data,quote_token:quote.quote_token};
}
const buy = (user,body,code=201,key=randomUUID()) => call(user,'POST','orders',body,code,key);
async function order(method='COD') {
  const {id} = await buy(ayu,await prepare(ayu,1,method));
  await post(seller,id,'accept');
  return id;
}
async function ship(id,cod=true) {
  await post(seller,id,'ship',{checked:true});
  await post(seller,id,'deliver',file(cod ? {paid:45000} : {}));
}

before(async () => {
  await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4',[database]);
  await root.query('USE ??',[database]);
  for (const script of ['schema','seed']) await root.query(await readFile(new URL('../'+script+'.sql',import.meta.url),'utf8'));
  const { app } = await import('../src/app.js');
  db = (await import('../src/db.js')).pool;
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  api = 'http://127.0.0.1:'+server.address().port+'/api/';
  [operator,seller,ayu,bima,pending] = await Promise.all(['admin','penjual','ayu','bima','mitra'].map(async name => (await login(name)).accessToken));
});
after(async () => {
  server?.close();
  await db?.end();
  await root.query('DROP DATABASE IF EXISTS ??',[database]);
  await root.end();
});

test('Login, refresh, logout dan batas peran',async () => {
  const auth = await login('ayu');
  const session = {refreshToken:auth.refreshToken};
  await call(null,'POST','auth/refresh',session);
  await call(null,'POST','auth/logout',session);
  await call(null,'POST','auth/refresh',session,401);
  await call(auth.accessToken,'GET','me',undefined,401);
  await call(ayu,'POST','categories',{name:'Terlarang'},403);
  await call(null,'POST','auth/register',{email:'baru@test.id',name:'Ita',role:'Super Admin',password:'12345678'},422);
});

test('UJI-01 COD, idempotensi, kewenangan dan pelunasan',async () => {
  const body = await prepare(ayu);
  const key = randomUUID();
  const a = await buy(ayu,body,201,key);
  const b = await buy(ayu,body,200,key);
  assert.equal(a.id,b.id);
  await detail(bima,a.id,404);
  await detail(pending,a.id,404);
  await post(seller,a.id,'accept');
  await post(seller,a.id,'ship',{checked:false},422);
  await post(seller,a.id,'ship',{checked:true});
  await post(seller,a.id,'deliver',file({paid:1}),422);
  await post(seller,a.id,'deliver',file({paid:45000}));
  await post(operator,a.id,'finish',{checked:true,reason:'Uji'},409);
  await post(ayu,a.id,'finish');
  const complete = await detail(ayu,a.id);
  assert.equal(complete.status,'Selesai');
  assert.equal(complete.payment_status,'Lunas COD');
  assert.equal(complete.history.length,5);
});

test('UJI-02 dan UJI-07 transfer, perbaikan, bukti privat, filter aksi, pencairan tunggal',async () => {
  const id = await order('Transfer');
  const action = async user => (await call(user,'GET','orders?action=1')).raw.find(o=>o.id===id)?.action;
  assert.equal(await action(ayu),'Unggah Bukti');
  await post(ayu,id,'payments',file({reference:'SC-450'},new Blob(['palsu'],{type:'image/png'})),422);
  await post(ayu,id,'payments',file({reference:'SALAH'}));
  assert.equal(await action(operator),'Verifikasi Transfer');
  const {proof_id} = await detail(operator,id);
  await call(seller,'GET','files/'+proof_id,undefined,403);
  await call(operator,'GET','files/'+proof_id);
  await post(operator,id,'verify',{approve:true,mutation_id:1},409);
  await post(operator,id,'verify',{approve:false,reason:'Cek kembali'});
  await post(ayu,id,'payments',file({reference:'SC-450'}));
  await root.query('UPDATE orders SET deadline=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE id=?',[id]);
  assert.equal((await detail(ayu,id)).payment_status,'Dalam Verifikasi');
  await post(operator,id,'verify',{approve:true,mutation_id:1});
  assert.equal(await action(seller),'Tandai Dikirim');
  await ship(id,false);
  await post(ayu,id,'finish');
  await post(operator,id,'payout',{reference:'BAYAR-001'});
  await post(operator,id,'payout',{reference:'BAYAR-002'},409);
  assert.equal((await call(seller,'GET','payouts'))[0].amount,45000);
  const second = await order('Transfer');
  await post(ayu,second,'payments',file({reference:'SC-450'}));
  await post(operator,second,'verify',{approve:true,mutation_id:1},409);
  await root.query('UPDATE orders SET deadline=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE id=?',[second]);
  await post(operator,second,'verify',{approve:false,reason:'Mutasi sudah digunakan'});
  assert.equal((await detail(ayu,second)).status,'Dibatalkan');
});

test('UJI-03 dua pembeli serentak dan stok kembali satu kali',async () => {
  const [left,right] = await Promise.all([prepare(ayu,7),prepare(bima,7)]);
  const results = await Promise.all([buy(ayu,left,0),buy(bima,right,0)]);
  assert.deepEqual(results.map(r=>r.code).sort(),[201,409]);
  const win = results.findIndex(r=>r.code===201);
  const uid = [ayu,bima][win], id = results[win].id;
  await post(uid,id,'cancel');
  await post(uid,id,'cancel',{},409);
  assert.equal((await detail(uid,id)).payment_status,'Dibatalkan');
  assert.equal((await call(ayu,'GET','products/7')).stock,1);
  await call([bima,ayu][win],'DELETE','cart/7');
});

test('Aduan, pembatalan setelah pengiriman dan pengembalian COD',async () => {
  const id = await order();
  await ship(id);
  await post(ayu,id,'complaints',file({reason:'Kemasan bocor'}));
  await post(ayu,id,'finish',{},409);
  await post(operator,id,'resolve',{cancel:true,reason:'Kerusakan terbukti'});
  assert.equal((await detail(ayu,id)).stock_restored,0);
  await post(operator,id,'refund',{reference:'RETUR'},422);
  await post(operator,id,'refund',{reference:'RETUR',checked:true});
  assert.equal((await detail(ayu,id)).payment_status,'Dikembalikan');
});

test('Tenggat konfirmasi dan penyelesaian manual setelah 48 jam',async () => {
  const a = await buy(ayu,await prepare(ayu));
  await root.query('UPDATE orders SET deadline=UTC_TIMESTAMP()-INTERVAL 1 SECOND WHERE id=?',[a.id]);
  assert.equal((await detail(ayu,a.id)).status,'Dibatalkan');
  const id = await order();
  await ship(id);
  await root.query('UPDATE orders SET delivered_at=UTC_TIMESTAMP()-INTERVAL 49 HOUR WHERE id=?',[id]);
  await post(operator,id,'finish',{checked:true,reason:'Bukti tanda terima sesuai'});
  assert.equal((await detail(ayu,id)).status,'Selesai');
});

test('UJI-04 CRUDS dan data berelasi tidak dapat dihapus sembarangan',async () => {
  const id = list => list.raw[0].id;
  await call(operator,'POST','categories',{name:'Uji unik',description:'Paket bahari'});
  await call(operator,'POST','categories',{name:'Uji unik',description:'Paket bahari'},409);
  const category = id(await call(operator,'GET','categories?q=unik'));
  await call(operator,'PUT','categories/'+category,{name:'Uji produk',description:'Hasil muara'});
  assert.equal((await call(operator,'GET','categories?q=muara'))[0].description,'Hasil muara');
  await call(operator,'POST','categories',{name:'Tanpa deskripsi',description:' '},422);
  const zone = {city:'Sleman',district:'Uji zona',active:true,cod:true};
  await call(operator,'POST','zones',zone);
  await call(operator,'POST','zones',zone,409);
  const zoneId = id(await call(operator,'GET','zones?q=Uji'));
  await call(operator,'PUT','zones/'+zoneId,{...zone,cod:false});
  assert.equal((await call(operator,'GET','zones?q=Uji'))[0].cod,0);
  await call(operator,'DELETE','zones/'+zoneId);
  const product = {name:'Udang uji',category_id:category,price:22000,grams:500,stock:15,description:'Uji katalog',freshness:'Segar'};
  await call(seller,'POST','products',file(product));
  const productId = id(await call(ayu,'GET','products?q=Udang%20uji'));
  const path = 'products/'+productId;
  await call(operator,'DELETE','categories/'+category,undefined,409);
  await call(seller,'PUT',path,file({...product,previous_stock:15,price:33000}));
  assert.equal((await call(ayu,'GET',path)).price,33000);
  await call(ayu,'POST','cart',{product_id:productId,quantity:1});
  await call(ayu,'POST','cart',{product_id:productId,quantity:1});
  assert.equal((await call(ayu,'GET','cart?q=Udang%20uji'))[0].quantity,2);
  await call(bima,'PUT','cart/'+productId,{quantity:2},404);
  await call(ayu,'PUT','cart/'+productId,{quantity:3});
  await call(seller,'DELETE',path,undefined,409);
  await call(seller,'PATCH',path,{active:false});
  assert.equal((await call(ayu,'GET','cart'))[0].active,0);
  await call(ayu,'DELETE','cart/'+productId);
  await call(seller,'DELETE',path);
  await call(operator,'DELETE','categories/'+category);
  await call(seller,'DELETE','products/1',undefined,409);
});

test('UJI-05 batas tarif, zona non-COD, rute gagal dan perubahan total',async () => {
  const body = await prepare(ayu);
  for (const [meters,fee] of [[1999,0],[2000,5000],[3999,5000],[4000,10000]]) {
    process.env.DEMO_ROUTE = String(meters);
    assert.equal((await call(ayu,'POST','orders/quote',body)).shipping,fee);
  }
  await buy(ayu,body,409);
  process.env.DEMO_ROUTE = 'fail';
  await call(ayu,'POST','orders/quote',body,422);
  process.env.DEMO_ROUTE = '1999';
  const other = await call(ayu,'POST','orders/quote',{...body,address_id:2});
  assert.equal(other.zone.cod,0);
  await buy(ayu,{...body,address_id:2,quote_token:other.quote_token},422);
  await call(ayu,'DELETE','cart/1');
});

test('UJI-06 Pesan Lagi memakai harga terbaru dan melewati stok kosong',async () => {
  await call(ayu,'POST','cart',{product_id:2,quantity:1});
  const id = await order();
  await post(seller,id,'ship',{checked:true});
  await post(seller,id,'deliver',file({paid:107000}));
  await post(ayu,id,'finish');
  await root.query('UPDATE products SET price=46000 WHERE id=1');
  await root.query('UPDATE products SET stock=0 WHERE id=2');
  const report = await post(ayu,id,'reorder');
  assert.match(report.message,/harga baru/);
  assert.match(report.message,/dilewati/);
  assert.equal((await call(ayu,'GET','cart'))[0].price,46000);
  await call(ayu,'DELETE','cart/1');
  await root.query('UPDATE products SET price=45000 WHERE id=1');
});

test('UJI-08 satu alamat utama, ganti pilihan dan hapus tanpa mengganti otomatis',async () => {
  const address = {label:'Uji rumah',recipient:'Ayu',phone:'08112345678',city:'Bantul',district:'Kasihan',
    latitude:-7.81,longitude:110.32,street:'Jl. Uji',is_primary:true};
  await call(ayu,'POST','addresses',address);
  const row = (await call(ayu,'GET','addresses?q=Uji'))[0];
  assert.equal(row.is_primary,1);
  await call(bima,'DELETE','addresses/'+row.id,undefined,404);
  await call(ayu,'PUT','addresses/'+row.id,{...address,label:'Baru'});
  await call(ayu,'PATCH','addresses/1/primary',{});
  await call(ayu,'PATCH','addresses/'+row.id+'/primary',{});
  const list = async () => (await call(ayu,'GET','addresses')).raw.filter(a=>a.is_primary);
  assert.equal((await list()).length,1);
  await call(ayu,'DELETE','addresses/'+row.id);
  assert.equal((await list()).length,0);
  await call(ayu,'PATCH','addresses/1/primary',{});
});

test('UJI-09 stok 4, 3, 1, 0, halaman kedua dan produk diarsipkan',async () => {
  const result = await call(ayu,'GET','products?page=2');
  assert.equal(result.raw.length,5);
  for (const stock of [4,3,1,0]) {
    const p = await call(seller,'GET','products/3');
    await call(seller,'PATCH','products/3',{stock,previous_stock:p.stock});
    const rows = (await call(seller,'GET','products?low=1')).raw;
    assert.equal(rows.some(p=>p.id===3),stock===1 || stock===3);
  }
  await call(ayu,'POST','cart',{product_id:3,quantity:1},409);
  await call(seller,'PATCH','products/1',{active:false});
  await call(ayu,'GET','products/1',undefined,404);
  await call(seller,'PATCH','products/1',{active:true});
});

test('Penangguhan menahan penjualan baru tanpa menghentikan pengiriman aktif',async () => {
  const id = await order();
  await call(operator,'PATCH','stores/1',{status:'Ditangguhkan',reason:'Peninjauan'});
  await call(ayu,'POST','cart',{product_id:1,quantity:1},409);
  await ship(id);
  await call(operator,'PATCH','stores/1',{status:'Aktif',reason:'Disetujui'});
  await post(ayu,id,'finish');
  assert.ok((await call(operator,'GET','audit')).raw.length);
});

test('Dua toko, pendaftaran, persetujuan dan keranjang yang tetap terpisah',async () => {
  const profile = {email:'laut@seacart.test',name:'Rina',password:'SeaCart!2026',role:'Penjual',
    store_name:'Mina Timur',latitude:-7.81,longitude:110.32};
  await call(null,'POST','auth/register',profile,201);
  await call(null,'POST','auth/register',profile,409);
  const store = (await call(operator,'GET','stores?q=Mina%20Timur'))[0];
  const auth = await login('laut');
  const token = auth.accessToken;
  const data = {name:'Kakap mitra',category_id:1,grams:500,stock:20,price:42000,description:'Ikan laut',freshness:'Segar'};
  await call(token,'POST','products',file(data),403);
  await call(operator,'PATCH','stores/'+store.id,{status:'Aktif',reason:'Alamat sesuai'});
  await call(token,'POST','products',file(data));
  const product = (await call(token,'GET','products'))[0];
  await call(seller,'PATCH','products/'+product.id,{stock:99,previous_stock:20},404);
  await call(ayu,'POST','cart',{product_id:product.id,quantity:1});
  const original = await prepare(ayu);
  await root.query('UPDATE products SET price=47000 WHERE id=1');
  await buy(ayu,original,409);
  await root.query('UPDATE products SET price=45000 WHERE id=1');
  const placed = await buy(ayu,original);
  const cart = (await call(ayu,'GET','cart')).raw;
  assert.equal(cart.length,1);
  assert.equal(cart[0].store_id,store.id);
  await post(seller,placed.id,'reject',{reason:'Tidak dapat dikirim'});
  await call(ayu,'DELETE','cart/'+product.id);
});

test('Aduan sebelum kirim, refund transfer penuh dan larangan pencairan',async () => {
  const {id} = await buy(ayu,await prepare(ayu,6,'Transfer'));
  await post(seller,id,'accept');
  await post(ayu,id,'payments',file({reference:'SC-550'}));
  await post(operator,id,'verify',{approve:true,mutation_id:3});
  await post(seller,id,'complaints',file({reason:'Produk rusak'}));
  await post(seller,id,'ship',{checked:true},409);
  await post(ayu,id,'complaints',file({reason:'Aduan kedua'}),409);
  await post(operator,id,'resolve',{cancel:false,reason:'Produk pengganti tersedia'});
  await post(ayu,id,'complaints',file({reason:'Produk pengganti tidak cocok'}));
  await post(operator,id,'resolve',{cancel:true,reason:'Kembalikan dana'});
  await post(operator,id,'refund',{reference:'REF-550'});
  await post(operator,id,'payout',{reference:'DUPLIKAT'},409);
  const row = await detail(ayu,id);
  assert.equal(row.stock_restored,1);
  assert.equal(row.payment_status,'Dikembalikan');
  const [[settlement]] = await root.query('SELECT amount FROM settlements WHERE order_id=?',[id]);
  assert.equal(settlement.amount,55000);
});

test('Dua kiriman checkout berkunci sama dan bukti melewati tenggat',async () => {
  const data = await prepare(bima,1,'Transfer');
  const key = randomUUID();
  const responses = await Promise.all([buy(bima,data,0,key),buy(bima,data,0,key)]);
  assert.equal(responses[0].id,responses[1].id);
  const id = responses[0].id;
  assert.ok(id);
  await post(seller,id,'accept');
  await root.query('UPDATE orders SET deadline=UTC_TIMESTAMP()-INTERVAL 2 MINUTE WHERE id=?',[id]);
  await post(bima,id,'payments',file({reference:'SC-450'}),409);
  assert.equal((await detail(bima,id)).status,'Dibatalkan');
  assert.equal((await detail(bima,id)).payment_status,'Dibatalkan');
});

test('FR-33 timeout OSRM menolak quote dan checkout tanpa mengubah stok atau keranjang', async t => {
  const body = await prepare(ayu);
  const before = (await call(ayu,'GET','products/1')).stock;
  const actual = global.fetch;
  delete process.env.DEMO_ROUTE;
  t.mock.method(global,'fetch',(url,...args) => String(url).startsWith(api) ?
    actual(url,...args) : Promise.reject(new DOMException('OSRM', 'TimeoutError')));
  try {
    await call(ayu,'POST','orders/quote',body,503);
    await buy(ayu,body,503);
    assert.equal((await call(ayu,'GET','products/1')).stock,before);
    assert.ok((await call(ayu,'GET','cart')).raw.some(row => row.id === 1));
    await call(ayu,'DELETE','cart/1');
  } finally {
    process.env.DEMO_ROUTE = '1999';
  }
});

test('FR-19 serah terima COD tanpa lampiran, pelunasan tetap wajib dan admin perlu bukti',async () => {
  const id = await order();
  await post(seller,id,'ship',{checked:true});
  await post(seller,id,'deliver',{paid:1},422);
  await post(seller,id,'deliver',{paid:(await detail(ayu,id)).total});
  const delivered = await detail(ayu,id);
  assert.equal(delivered.delivery_id,null);
  assert.equal(delivered.payment_status,'Lunas COD');
  await root.query('UPDATE orders SET delivered_at=UTC_TIMESTAMP()-INTERVAL 49 HOUR WHERE id=?',[id]);
  await post(operator,id,'finish',{checked:true,reason:'Tes'},409);
  await post(ayu,id,'finish');
});

test('Migrasi skema lama aman saat dijalankan kembali', async () => {
  const {upgrade} = await import('../src/migrate.js');
  await root.query('ALTER TABLE categories DROP COLUMN description');
  await root.query("UPDATE payments SET payment_status='Belum Dibayar' WHERE payment_status='Dibatalkan'");
  await root.query(`ALTER TABLE payments MODIFY payment_status ENUM('Belum Dibayar','Menunggu Penagihan COD',
    'Lunas COD','Menunggu Transfer','Dalam Verifikasi','Perlu Perbaikan','Terverifikasi','Pengembalian Diproses','Dikembalikan') NOT NULL`);
  await upgrade(root);
  await upgrade(root);
  const [rows] = await root.query(`SELECT p.payment_status FROM orders o JOIN payments p ON p.order_id=o.id
    WHERE o.status='Dibatalkan' AND p.paid_at IS NULL`);
  assert.ok(rows.length && rows.every(r => r.payment_status === 'Dibatalkan'));
  await root.query('SELECT description FROM categories');
});

test('Sotong Kupas Rp69.000, bukti setelah konfirmasi dan serah terima tanpa foto',async () => {
  process.env.DEMO_ROUTE = '2457';
  try {
    const [[item]] = await root.query("SELECT id FROM products WHERE name='Sotong Kupas'");
    const {id} = await buy(ayu,await prepare(ayu,item.id,'Transfer'));
    assert.equal((await detail(ayu,id)).total,69000);
    await post(ayu,id,'payments',file({reference:'SC-690'}),409);
    await post(seller,id,'accept');
    await post(ayu,id,'payments',{reference:'SC-690'},422);
    await post(ayu,id,'payments',file({reference:'SC-690'}));
    const check = await detail(operator,id);
    assert.equal(check.payment_status,'Dalam Verifikasi');
    await call(operator,'GET','files/'+check.proof_id);
    const mutation = (await call(operator,'GET','mutations')).raw.find(m => m.reference === 'SC-690');
    await post(operator,id,'verify',{approve:true,mutation_id:mutation.id});
    await post(seller,id,'ship',{checked:true});
    const form = new FormData();
    form.append('checked','true');
    await post(seller,id,'deliver',form);
    const delivered = await detail(ayu,id);
    assert.equal(delivered.delivery_id,null);
    assert.equal(delivered.payment_status,'Terverifikasi');
    await post(ayu,id,'finish');
  } finally { process.env.DEMO_ROUTE = '1999'; }
});
