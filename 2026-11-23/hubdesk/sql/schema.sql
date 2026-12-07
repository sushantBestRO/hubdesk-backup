-- BRL Hub Desk (PHP + MySQL) · schema v2.0 · 30 Oct 2026
-- Robot-owned data lives here. The P.C's yellow tabs (Hub Setup, Hubs, Doers, Vehicle Master, Mail Rules,
-- Booking Contacts, Delivery Instructions, Client Rules) stay in the hub Google Sheet and are read every tick.
-- All times are IST (Asia/Kolkata). Safe to run again: every table is CREATE IF NOT EXISTS.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS trips (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trip_id VARCHAR(40) NOT NULL UNIQUE,
  vehicle_no VARCHAR(16) NOT NULL,
  vehicle_type VARCHAR(60) DEFAULT '',
  desk_o2d VARCHAR(40) DEFAULT '',
  first_cn_at DATETIME NULL,
  lrs INT DEFAULT 0,
  pkgs INT NULL,
  loaded_kg DECIMAL(12,2) NULL,
  capacity_kg DECIMAL(12,2) NULL,
  fill_pct DECIMAL(6,3) NULL,
  capacity_cft DECIMAL(12,2) NULL,
  planned_stops VARCHAR(400) DEFAULT '',
  stops_done VARCHAR(600) DEFAULT '',
  now_at_gps VARCHAR(300) DEFAULT '',
  gps_time DATETIME NULL,
  gps_source VARCHAR(30) DEFAULT '',
  km_to_rewari INT NULL,
  closest_to_rewari_km INT NULL,
  standing_since DATETIME NULL,
  rewari_in_at DATETIME NULL,
  rewari_in_by VARCHAR(80) DEFAULT '',
  rewari_out_at DATETIME NULL,
  planned_decision_by DATETIME NULL,
  actual_decided_at DATETIME NULL,
  decided_by VARCHAR(80) DEFAULT '',
  vehicle_closing_status VARCHAR(60) DEFAULT '',
  closing_note VARCHAR(400) DEFAULT '',
  hold_reason_vehicle VARCHAR(120) DEFAULT '',
  hold_release_by DATETIME NULL,
  return_load_next_trip VARCHAR(300) DEFAULT '',
  trip_status VARCHAR(60) DEFAULT '',
  flag VARCHAR(400) DEFAULT '',
  next_action_by VARCHAR(120) DEFAULT '',
  driver_mobile VARCHAR(10) DEFAULT '',
  driver_link VARCHAR(300) DEFAULT '',
  stop_state TEXT,
  updated_at DATETIME NULL,
  KEY k_veh (vehicle_no), KEY k_status (trip_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lrs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trip_id VARCHAR(40) NOT NULL,
  lr_no VARCHAR(40) NOT NULL UNIQUE,
  cn_date DATETIME NULL,
  series_office VARCHAR(120) DEFAULT '',
  o2d VARCHAR(20) DEFAULT '',
  billing_party VARCHAR(200) DEFAULT '',
  consignee VARCHAR(200) DEFAULT '',
  from_place VARCHAR(120) DEFAULT '',
  destination VARCHAR(120) DEFAULT '',
  consignee_pincode VARCHAR(6) DEFAULT '',
  pkgs INT NULL,
  weight_kg DECIMAL(12,2) NULL,
  ewb_no VARCHAR(20) DEFAULT '',
  ewb_valid_until DATETIME NULL,
  planned_at_rewari VARCHAR(40) DEFAULT '',
  optional_stop VARCHAR(30) DEFAULT '',
  optional_stop_decision VARCHAR(300) DEFAULT '',
  rewari_decision VARCHAR(40) DEFAULT '',
  decided_at DATETIME NULL,
  decided_by VARCHAR(80) DEFAULT '',
  pkgs_offloaded INT NULL,
  shortage_damage VARCHAR(2) DEFAULT '',
  photo VARCHAR(300) DEFAULT '',
  hold_reason VARCHAR(120) DEFAULT '',
  release_by DATETIME NULL,
  onward_vehicle VARCHAR(16) DEFAULT '',
  onward_kind VARCHAR(10) DEFAULT '',
  onward_driver_mobile VARCHAR(10) DEFAULT '',
  onward_loaded_at DATETIME NULL,
  part_b_status VARCHAR(120) DEFAULT '',
  delivered_at DATETIME NULL,
  reached_at DATETIME NULL,
  lr_status VARCHAR(80) DEFAULT '',
  updated_at DATETIME NULL,
  KEY k_trip (trip_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  at DATETIME NOT NULL,
  hub VARCHAR(20) DEFAULT '',
  who VARCHAR(80) DEFAULT '',
  login VARCHAR(120) DEFAULT '',
  trip_id VARCHAR(40) DEFAULT '',
  vehicle VARCHAR(16) DEFAULT '',
  lr_no VARCHAR(400) DEFAULT '',
  action VARCHAR(200) DEFAULT '',
  pkgs INT NULL,
  shortage_damage VARCHAR(2) DEFAULT '',
  photo VARCHAR(300) DEFAULT '',
  reason VARCHAR(200) DEFAULT '',
  release_by DATETIME NULL,
  note VARCHAR(600) DEFAULT '',
  KEY k_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS halts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  card_id VARCHAR(60) NOT NULL UNIQUE,
  trip_id VARCHAR(40) DEFAULT '',
  vehicle VARCHAR(16) DEFAULT '',
  place VARCHAR(300) DEFAULT '',
  lat DECIMAL(10,6) NULL,
  lng DECIMAL(10,6) NULL,
  standing_since DATETIME NULL,
  hours INT NULL,
  card VARCHAR(30) DEFAULT '',
  desk_status VARCHAR(80) DEFAULT '',
  desk_note VARCHAR(400) DEFAULT '',
  answered_at DATETIME NULL,
  answered_by VARCHAR(80) DEFAULT '',
  check_again_at DATETIME NULL,
  detention_from DATETIME NULL,
  driver_said VARCHAR(80) DEFAULT '',
  driver_reason VARCHAR(120) DEFAULT '',
  driver_voice VARCHAR(300) DEFAULT '',
  driver_pod_photo VARCHAR(300) DEFAULT '',
  driver_at DATETIME NULL,
  gps_km_to_consignee INT NULL,
  flag VARCHAR(300) DEFAULT '',
  KEY k_veh (vehicle)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS driver_links (
  id INT AUTO_INCREMENT PRIMARY KEY,
  token VARCHAR(64) NOT NULL UNIQUE,
  trip_id VARCHAR(60) NOT NULL,
  vehicle VARCHAR(16) DEFAULT '',
  driver_mobile VARCHAR(10) DEFAULT '',
  created_at DATETIME NULL,
  link VARCHAR(300) DEFAULT '',
  sent_at DATETIME NULL,
  sent_via VARCHAR(120) DEFAULT '',
  last_answer_at DATETIME NULL,
  KEY k_trip (trip_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS board (
  id INT AUTO_INCREMENT PRIMARY KEY,
  row_key VARCHAR(80) NOT NULL UNIQUE,
  vehicle_no VARCHAR(16) NOT NULL,
  status VARCHAR(40) DEFAULT '',
  reason VARCHAR(300) DEFAULT '',
  booking_office VARCHAR(120) DEFAULT '',
  booking_contact VARCHAR(80) DEFAULT '',
  cns TEXT,
  cn_count INT DEFAULT 0,
  first_cn_date DATETIME NULL,
  billing_party VARCHAR(300) DEFAULT '',
  consignee VARCHAR(200) DEFAULT '',
  consignor VARCHAR(300) DEFAULT '',
  destination VARCHAR(120) DEFAULT '',
  pkgs INT NULL,
  weight_kg DECIMAL(12,2) NULL,
  to_pay DECIMAL(12,2) NULL,
  gps_now VARCHAR(300) DEFAULT '',
  gps_time DATETIME NULL,
  km_to_destination INT NULL,
  reached_at DATETIME NULL,
  reached_by VARCHAR(80) DEFAULT '',
  days_at_party DECIMAL(6,1) NULL,
  unloading_started DATETIME NULL,
  unloaded_at DATETIME NULL,
  unloaded_by VARCHAR(120) DEFAULT '',
  detention_per_day DECIMAL(10,2) NULL,
  detention_confirmed_by VARCHAR(160) DEFAULT '',
  payment_collected VARCHAR(300) DEFAULT '',
  instruction TEXT,
  client_rule TEXT,
  last_escalation DATETIME NULL,
  escalations INT DEFAULT 0,
  desk_note VARCHAR(600) DEFAULT '',
  updated_at DATETIME NULL,
  updated_by VARCHAR(80) DEFAULT '',
  lat DECIMAL(10,6) NULL,
  lng DECIMAL(10,6) NULL,
  KEY k_veh (vehicle_no), KEY k_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS damage (
  id INT AUTO_INCREMENT PRIMARY KEY,
  report_id VARCHAR(40) NOT NULL UNIQUE,
  at DATETIME NOT NULL,
  by_name VARCHAR(80) DEFAULT '',
  vehicle_no VARCHAR(16) DEFAULT '',
  lr_cn VARCHAR(400) DEFAULT '',
  consignor VARCHAR(300) DEFAULT '',
  consignee VARCHAR(200) DEFAULT '',
  booking_office VARCHAR(120) DEFAULT '',
  type VARCHAR(30) DEFAULT '',
  qty INT NULL,
  unit VARCHAR(20) DEFAULT '',
  seal_ok VARCHAR(20) DEFAULT '',
  what_happened VARCHAR(600) DEFAULT '',
  photos TEXT,
  repeat_30d INT DEFAULT 1,
  mailed_to VARCHAR(300) DEFAULT '',
  status VARCHAR(20) DEFAULT 'OPEN',
  booking_reply VARCHAR(600) DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS instructions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ref VARCHAR(60) NOT NULL,
  instruction VARCHAR(80) NOT NULL,
  amount DECIMAL(12,2) NULL,
  details VARCHAR(400) DEFAULT '',
  given_by VARCHAR(160) DEFAULT '',
  given_at DATETIME NULL,
  status VARCHAR(10) DEFAULT 'ACTIVE',
  done_at DATETIME NULL,
  done_by VARCHAR(80) DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS geo_cache (
  q_key VARCHAR(200) PRIMARY KEY,
  query VARCHAR(300) DEFAULT '',
  lat DECIMAL(10,6) NULL,
  lng DECIMAL(10,6) NULL,
  at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS robot_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  at DATETIME NOT NULL,
  job VARCHAR(40) DEFAULT '',
  what TEXT,
  seconds INT DEFAULT 0,
  status VARCHAR(20) DEFAULT '',
  KEY k_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- every robot mail: DRAFT (waits here, P.C reads it on the admin page), SENT, FAILED or SKIPPED
CREATE TABLE IF NOT EXISTS outbox (
  id INT AUTO_INCREMENT PRIMARY KEY,
  at DATETIME NOT NULL,
  code VARCHAR(10) DEFAULT '',
  mode VARCHAR(10) DEFAULT '',
  to_list VARCHAR(1000) DEFAULT '',
  cc_list VARCHAR(1000) DEFAULT '',
  subject VARCHAR(400) DEFAULT '',
  html MEDIUMTEXT,
  from_name VARCHAR(120) DEFAULT '',
  reply_to VARCHAR(120) DEFAULT '',
  error VARCHAR(400) DEFAULT '',
  KEY k_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- small robot memory (replaces Apps Script "Script properties"): once-only mail keys, halt anchors, FASTag cache …
CREATE TABLE IF NOT EXISTS kv (
  k VARCHAR(190) PRIMARY KEY,
  v MEDIUMTEXT,
  at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
