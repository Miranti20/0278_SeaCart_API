SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  role ENUM('Pembeli','Penjual','Super Admin') NOT NULL,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) UNIQUE NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stores (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  latitude DECIMAL(10,7) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DECIMAL(10,7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  status ENUM('Menunggu Verifikasi','Aktif','Ditolak','Ditangguhkan') NOT NULL DEFAULT 'Menunggu Verifikasi',
  reason VARCHAR(500),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS categories (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(90) NOT NULL UNIQUE,
  description VARCHAR(500) NOT NULL DEFAULT ''
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS uploads (
  id INT PRIMARY KEY AUTO_INCREMENT,
  owner_id INT NOT NULL,
  kind ENUM('product','payment','delivery','complaint') NOT NULL,
  mime VARCHAR(30) NOT NULL,
  bytes MEDIUMBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id INT PRIMARY KEY AUTO_INCREMENT,
  store_id INT NOT NULL,
  category_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  grade VARCHAR(60) NOT NULL DEFAULT '',
  freshness ENUM('Hidup','Segar','Beku') NOT NULL,
  grams INT UNSIGNED NOT NULL CHECK (grams > 0),
  price INT UNSIGNED NOT NULL CHECK (price > 0),
  stock INT UNSIGNED NOT NULL,
  description TEXT NOT NULL,
  photo_id INT,
  sample_photo VARCHAR(40),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  INDEX (store_id, active, stock),
  FOREIGN KEY (category_id) REFERENCES categories(id),
  FOREIGN KEY (store_id) REFERENCES stores(id),
  FOREIGN KEY (photo_id) REFERENCES uploads(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cart_items (
  buyer_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT UNSIGNED NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (buyer_id, product_id),
  FOREIGN KEY (buyer_id) REFERENCES users(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS addresses (
  id INT PRIMARY KEY AUTO_INCREMENT,
  buyer_id INT NOT NULL,
  label VARCHAR(70) NOT NULL,
  recipient VARCHAR(100) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  city VARCHAR(80) NOT NULL,
  district VARCHAR(80) NOT NULL,
  street VARCHAR(350) NOT NULL,
  latitude DECIMAL(10,7) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DECIMAL(10,7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  primary_owner INT GENERATED ALWAYS AS (IF(is_primary, buyer_id, NULL)) STORED UNIQUE,
  FOREIGN KEY (buyer_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS shipping_zones (
  id INT PRIMARY KEY AUTO_INCREMENT,
  city VARCHAR(80) NOT NULL,
  district VARCHAR(80) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  cod BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (city, district)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id INT PRIMARY KEY AUTO_INCREMENT,
  number VARCHAR(32) NOT NULL UNIQUE,
  buyer_id INT NOT NULL,
  store_id INT NOT NULL,
  store_name VARCHAR(120) NOT NULL,
  request_key VARCHAR(100) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  address JSON NOT NULL,
  zone JSON NOT NULL,
  distance_meters INT UNSIGNED NOT NULL,
  route_source VARCHAR(50) NOT NULL,
  shipping INT UNSIGNED NOT NULL,
  subtotal BIGINT UNSIGNED NOT NULL,
  total BIGINT UNSIGNED NOT NULL,
  status ENUM('Menunggu Konfirmasi','Menunggu Pembayaran','Diproses','Dikirim','Sudah Diantar','Selesai','Dibatalkan') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deadline DATETIME,
  delivered_at DATETIME,
  delivery_id INT,
  stock_restored BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (buyer_id, request_key),
  INDEX (store_id, status), INDEX (status, deadline), INDEX (created_at),
  FOREIGN KEY (delivery_id) REFERENCES uploads(id),
  FOREIGN KEY (buyer_id) REFERENCES users(id),
  FOREIGN KEY (store_id) REFERENCES stores(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  grade VARCHAR(60) NOT NULL,
  freshness VARCHAR(12) NOT NULL,
  grams INT UNSIGNED NOT NULL,
  price INT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  PRIMARY KEY (order_id, product_id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS test_bank_mutations (
  id INT PRIMARY KEY AUTO_INCREMENT,
  reference VARCHAR(64) UNIQUE NOT NULL,
  destination VARCHAR(40) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  order_id INT PRIMARY KEY,
  method ENUM('COD','Transfer') NOT NULL,
  payment_status ENUM('Belum Dibayar','Menunggu Penagihan COD','Lunas COD','Menunggu Transfer','Dalam Verifikasi','Perlu Perbaikan','Terverifikasi','Pengembalian Diproses','Dikembalikan','Dibatalkan') NOT NULL,
  reference VARCHAR(64),
  mutation_id INT UNIQUE,
  proof_id INT,
  rejection VARCHAR(500),
  paid_at DATETIME,
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (proof_id) REFERENCES uploads(id),
  FOREIGN KEY (mutation_id) REFERENCES test_bank_mutations(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS complaints (
  id INT PRIMARY KEY AUTO_INCREMENT,
  order_id INT NOT NULL,
  user_id INT NOT NULL,
  reason VARCHAR(500) NOT NULL,
  notes TEXT NOT NULL,
  attachment_id INT,
  decision VARCHAR(50),
  resolution VARCHAR(500),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME,
  open_order INT GENERATED ALWAYS AS (IF(resolved_at IS NULL, order_id, NULL)) STORED UNIQUE,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (attachment_id) REFERENCES uploads(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS settlements (
  order_id INT PRIMARY KEY,
  kind ENUM('Pencairan','Pengembalian') NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  reference VARCHAR(80) UNIQUE,
  settled_at DATETIME,
  FOREIGN KEY (order_id) REFERENCES orders(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT,
  action VARCHAR(90) NOT NULL,
  reason VARCHAR(500),
  order_id INT,
  target VARCHAR(150),
  order_status VARCHAR(40),
  payment_status VARCHAR(40),
  attachment_id INT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (order_id, id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (attachment_id) REFERENCES uploads(id)
) ENGINE=InnoDB;
