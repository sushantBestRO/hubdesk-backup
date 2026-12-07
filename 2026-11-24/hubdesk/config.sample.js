/* BRL Hub Desk (Node) · server settings (passwords, keys, IDs). Copy to config.js and fill in.
   config.js must never be sent by mail / WhatsApp. Everything the P.C changes day to day stays in the hub Google Sheet
   (Hub Setup, Hubs, Doers, Vehicle Master, Mail Rules, Booking Contacts …). */
const path = require('path');
module.exports = {
  // web server (nginx sends https://bestroadways.com/hub/ → here)
  port: 3080,
  bind: '127.0.0.1',
  public_url: 'https://bestroadways.com/hub/',   // the address phones open
  run_robot: true,        // true = the 10-minute robot runs inside this server. false = run "node cli.js tick" from cron instead
  tick_key: '',           // optional: long random text to allow GET /tick?key=… ; blank = off
  mirror: true,           // write the robot tabs of the hub Google Sheet (Trips, Trip LRs, Hub Events, Delivery Board …) from MySQL after every tick and tap

  // MySQL / MariaDB
  db_host: 'localhost', db_port: 3306, db_name: 'brl_hub', db_user: 'brl_hub', db_pass: '',

  // Google: service account key file (JSON), kept outside the project folder. Share these sheets with its e-mail:
  //   hub sheet (the app writes its robot tabs back) + Booking O2D + Trailer O2D = Editor · Data Hub = Viewer
  google_sa_json: path.join(__dirname, '..', 'secrets', 'google-service-account.json'),
  hub_sheet_id: '18JHev1DiLXazAQ4dAye-mUYyazozsGl5P5QholCH51U',
  data_hub_id: '',        // blank = taken from Hub Setup "Data Hub sheet ID (robot 48)"
  google_maps_key: '',    // optional Geocoding API key. Blank = OpenStreetMap (slower, free)

  // mails (MODE in Hub Setup decides DRAFT / SEND). smtp.gmail.com:587 with fms@ + app password, or smtp-relay.gmail.com:587
  smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_user: 'fms@bestroadways.com', smtp_pass: '', mail_from: 'fms@bestroadways.com',

  // optional outside services — leave blank until IT adds the keys
  perfios_headers: {},    // { 'x-secure-id': '…', 'x-secure-cred': '…', 'x-organization-ID': '…' }
  perfios_ewb_url: '', perfios_ewb_body: '', perfios_fastag_provider: '',
  dt_api_key: '', dt_from: '',                 // DoubleTick WhatsApp (dt_from = 91XXXXXXXXXX)
  fleetx_token: '',          // own-fleet GPS direct from Fleetx (bearer token) — 20 Nov 2026
  gtropy_company_tokens: '', // own-fleet GPS direct from GTropy company API (ctyf.co.in token; comma-separate for several accounts)
  intangles_url: '', intangles_headers: {},    // https://…/fix?veh={veh}
  efleet_headers: null,                        // only if the Data Hub is not used
  ewb_url: '', ewb_headers: {},                // old e-way bill GET (before Perfios)
  wa_url: '', wa_headers: {}, wa_body: '',     // any SMS / WhatsApp provider for driver links

  upload_dir: '',         // blank = public/uploads (photos, voice notes)

  // testing only
  masters_file: '', test_dump_file: '', test_gps_file: '',
};
