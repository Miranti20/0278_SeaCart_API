-- Jalankan pada database demo kosong. Semua akun memakai SeaCart!2026.
START TRANSACTION;
INSERT INTO users (id,role,name,email,password_hash) VALUES
(1,'Super Admin','Operator SeaCart','admin@seacart.test','$2b$10$Xu.sh9gBMiMdDp.MfYN/TOb1lCQ/RRAEtcnzjpAtFi0JTugdQnHR2'),
(2,'Penjual','Dimas','penjual@seacart.test','$2b$10$Xu.sh9gBMiMdDp.MfYN/TOb1lCQ/RRAEtcnzjpAtFi0JTugdQnHR2'),
(3,'Penjual','Tari','mitra@seacart.test','$2b$10$Xu.sh9gBMiMdDp.MfYN/TOb1lCQ/RRAEtcnzjpAtFi0JTugdQnHR2'),
(4,'Pembeli','Ayu','ayu@seacart.test','$2b$10$Xu.sh9gBMiMdDp.MfYN/TOb1lCQ/RRAEtcnzjpAtFi0JTugdQnHR2'),
(5,'Pembeli','Bima','bima@seacart.test','$2b$10$Xu.sh9gBMiMdDp.MfYN/TOb1lCQ/RRAEtcnzjpAtFi0JTugdQnHR2');

INSERT INTO stores (id,user_id,name,latitude,longitude,status) VALUES
(1,2,'Bahari Segar',-7.80959,110.32313,'Aktif'),
(2,3,'Pesisir Mina',-7.7754,110.3761,'Menunggu Verifikasi');

INSERT INTO categories (id,name,description) VALUES
(1,'Ikan Segar','Ikan laut segar dalam kemasan siap masak.'),
(2,'Udang','Udang utuh atau kupas dalam berbagai ukuran.'),
(3,'Kepiting & Rajungan','Kepiting dan rajungan berdasarkan berat dan kondisi.'),
(4,'Kerang','Aneka kerang pilihan dari pemasok.'),
(5,'Cumi & Sotong','Cumi dan sotong utuh atau sudah dibersihkan.');

INSERT INTO products (store_id,category_id,name,grade,freshness,grams,price,stock,description,sample_photo) VALUES
(1,1,'Kakap Merah','A','Segar',500,45000,16,'Kakap Merah segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','fish'),
(1,1,'Tuna Sirip Kuning','Premium','Segar',500,62000,12,'Tuna Sirip Kuning segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','fish'),
(1,1,'Kembung Laut','Sedang','Segar',500,24000,3,'Kembung Laut segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','fish'),
(1,1,'Tenggiri Fillet','A','Beku',250,39000,8,'Tenggiri Fillet beku pilihan, dikemas per 250 gram. Simpan dalam freezer.','fish'),
(1,1,'Bandeng Segar','Premium','Segar',500,29000,12,'Bandeng Segar segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','fish'),
(1,2,'Udang Vaname','Sedang','Segar',500,55000,20,'Udang Vaname segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','shrimp'),
(1,2,'Udang Windu','A','Segar',500,79000,1,'Udang Windu segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','shrimp'),
(1,2,'Udang Jerbung','Premium','Segar',250,37000,11,'Udang Jerbung segar pilihan, dikemas per 250 gram. Simpan dingin dan olah pada hari yang sama.','shrimp'),
(1,2,'Udang Kupas','Sedang','Beku',250,34000,0,'Udang Kupas beku pilihan, dikemas per 250 gram. Simpan dalam freezer.','shrimp'),
(1,2,'Ebi Laut','A','Beku',200,31000,2,'Ebi Laut beku pilihan, dikemas per 200 gram. Simpan dalam freezer.','shrimp'),
(1,3,'Kepiting Bakau','Premium','Hidup',500,95000,13,'Kepiting Bakau hidup pilihan, dikemas per 500 gram. Segera olah setelah diterima.','crab'),
(1,3,'Rajungan Biru','Sedang','Segar',500,67000,9,'Rajungan Biru segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','crab'),
(1,3,'Kepiting Soka','A','Beku',300,72000,3,'Kepiting Soka beku pilihan, dikemas per 300 gram. Simpan dalam freezer.','crab'),
(1,3,'Daging Rajungan','Premium','Beku',250,89000,8,'Daging Rajungan beku pilihan, dikemas per 250 gram. Simpan dalam freezer.','crab'),
(1,3,'Kepiting Telur','Sedang','Hidup',500,125000,1,'Kepiting Telur hidup pilihan, dikemas per 500 gram. Segera olah setelah diterima.','crab'),
(1,4,'Kerang Hijau','A','Hidup',1000,27000,14,'Kerang Hijau hidup pilihan, dikemas per 1000 gram. Segera olah setelah diterima.','mussels'),
(1,4,'Kerang Dara','Premium','Segar',500,26000,0,'Kerang Dara segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','mussels'),
(1,4,'Kerang Bambu','Sedang','Segar',500,43000,5,'Kerang Bambu segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','mussels'),
(1,4,'Kerang Simping','A','Segar',500,52000,6,'Kerang Simping segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','mussels'),
(1,4,'Tiram Laut','Premium','Hidup',500,48000,2,'Tiram Laut hidup pilihan, dikemas per 500 gram. Segera olah setelah diterima.','mussels'),
(1,5,'Cumi Bangka','Sedang','Segar',500,58000,15,'Cumi Bangka segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','squid'),
(1,5,'Sotong Putih','A','Segar',500,47000,4,'Sotong Putih segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','squid'),
(1,5,'Cumi Cincin','Premium','Beku',250,35000,5,'Cumi Cincin beku pilihan, dikemas per 250 gram. Simpan dalam freezer.','squid'),
(1,5,'Cumi Telur','Sedang','Segar',500,71000,3,'Cumi Telur segar pilihan, dikemas per 500 gram. Simpan dingin dan olah pada hari yang sama.','squid'),
(1,5,'Sotong Kupas','A','Beku',500,64000,1,'Sotong Kupas beku pilihan, dikemas per 500 gram. Simpan dalam freezer.','squid');

INSERT INTO shipping_zones (city,district,active,cod) VALUES
('Bantul','Kasihan',1,1), ('Sleman','Gamping',1,0), ('Yogyakarta','Wirobrajan',1,1),
('Bantul','Sewon',0,0);

INSERT INTO addresses (buyer_id,label,recipient,phone,city,district,street,latitude,longitude,is_primary) VALUES
(4,'Rumah','Ayu','081200000001','Bantul','Kasihan','Jl. Brawijaya, Tamantirto',-7.81019,110.32461,1),
(4,'Kantor','Ayu','081200000001','Sleman','Gamping','Jl. Gamping Kidul',-7.79529,110.31784,0),
(5,'Rumah','Bima','081200000002','Bantul','Kasihan','Jl. Ring Road Barat, Tamantirto',-7.81019,110.32461,1);

INSERT INTO test_bank_mutations (reference,destination,amount) VALUES
('SC-450','8800278',45000), ('SC-500','8800278',50000), ('SC-550','8800278',55000),
('SC-950','8800278',95000), ('SC-1000','8800278',100000), ('SC-690','8800278',69000);
COMMIT;
