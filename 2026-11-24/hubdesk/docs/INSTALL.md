# BRL Hub Desk v2 — Node.js + MySQL · install guide

This is the same app as the PHP version. It has the same pages, the same robot, the same mails R1–R18 and the same O2D write-back. Only the server language is different.

It needs:
- Node.js 18 or newer (22 recommended)
- MySQL 5.7+ or MariaDB 10.3+
- nginx in front of it, which bestroadways.com already has
- outbound access to `sheets.googleapis.com`, `oauth2.googleapis.com` and `smtp.gmail.com`

## What is in the zip

| Path | What it is |
|---|---|
| `server.js` | The web server. It serves the desk page, driver page, `/api`, `/admin` (the P.C page), and runs the 10-minute robot. |
| `cli.js` | `setup` · `migrate` · `tick` · `morning` |
| `config.sample.js` | Copy to `config.js` and fill in. **Never mail or WhatsApp `config.js`.** |
| `src/` | The back end: `util`, `db`, `google`, `masters`, `mail`, `sources`, `core/*` (hub, alerts, north, perfios, whatsapp), `api/*` (auth, desk, delivery, driver), `admin` |
| `public/` | The pages phones open: `index.html`, `driver.html`, `sw.js`, icons, `uploads/` (photos and voice notes) |
| `web-src/` | The source of `index.html`. Run `python3 web-src/build.py` after changing `app.js`, `app.css` or `shell.html`. |
| `sql/schema.sql` | The tables. Created by `node cli.js setup`. |

## Steps (Sushant)

1. **Database**
   ```sql
   CREATE DATABASE brl_hub CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'brl_hub'@'localhost' IDENTIFIED BY '<strong password>';
   GRANT ALL ON brl_hub.* TO 'brl_hub'@'localhost';
   ```
2. **Files.** Unzip to `/var/www/hubdesk`. Then:
   ```bash
   cd /var/www/hubdesk
   npm install --omit=dev
   cp config.sample.js config.js
   ```
   Fill in `config.js`: the db_* settings, `public_url`, and `smtp_pass`. Shishir adds the keys.
3. **Google key (Shishir).** Put the service-account JSON at `/var/www/secrets/google-service-account.json`. It must be outside the project folder, with permissions 600.
   - Share the Data Hub with the service-account e-mail as **Viewer**.
   - Share the hub sheet, Booking O2D and Trailer O2D as **Editor** (the hub sheet because the app writes its robot tabs back).
4. **Create the tables:** `node cli.js setup`
5. **Run the server with PM2** so it restarts by itself and starts again after a reboot:
   ```bash
   npm i -g pm2
   pm2 start server.js --name hubdesk
   pm2 save
   pm2 startup
   ```
   Logs: `pm2 logs hubdesk`
6. **nginx.** Add this to the bestroadways.com server block, then run `nginx -t && systemctl reload nginx`:
   ```nginx
   location /hub/ {
     proxy_pass http://127.0.0.1:3080/;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_set_header X-Forwarded-Proto $scheme;
     client_max_body_size 40m;      # photos / voice notes
   }
   ```
7. **Test before go-live, with MODE still DRAFT**
   - Open `https://bestroadways.com/hub/`, enter a PIN, and check that the Delivery and Hub tabs fill.
   - Open `https://bestroadways.com/hub/admin` with a P.C PIN. Robot log should show `ok · ERP … CNs` every 10 minutes.
   - Run `node cli.js morning`, then check that the R1 morning mail appears as a DRAFT under `/admin` → Mails.

## Go-live day (moving over from Apps Script)

1. In Apps Script project 58 (as fms@) paste `docs/58z_HandOver_To_App.gs` and run **rhHandOverToApp** once. It deletes the **rhTick** trigger and lets the app write the hub sheet's robot tabs. **The two robots must never run together.**
2. Run `node cli.js migrate` once. It copies Trips, Trip LRs, Hub Events, Halt Cards, Driver Links, Delivery Board, Damage and Geo Cache into MySQL. Running it twice does not create duplicates.
3. `pm2 restart hubdesk`, then check `/admin` → Robot log.
4. Give the desk the new address: `bestroadways.com/hub/`. PINs stay the same.
5. MODE (Hub Setup tab) stays **DRAFT** until the P.C has seen a few clean days of mails in `/admin` → Mails. Then switch it to SEND.

## The hub Google Sheet stays the register (v2.1)

The app keeps its data in MySQL and writes it back into the hub sheet's robot tabs — **Trips, Trip LRs, Hub Events, Rewari Stock, Halt Cards, Available for load · NCR, Driver Links, Delivery Board, Damage & Claims, Robot Log**, plus a new **Mail Outbox** tab (every robot mail, DRAFT or SENT, with a link to read it on /admin):
- after every 10-minute tick: all tabs;
- 20 seconds after the last tap on the page (desk, driver link, /admin): the tabs that tap can change.
So the P.C, the Director and any other robot reading those tabs see the same thing as the page. Nobody types in them.
`node cli.js mirror` writes them all now. `mirror: false` in config.js switches the mirror off.
Needs: the service account as **Editor** on the hub sheet, and the tab protections opened to it (rhHandOverToApp above does that). If a tab is still locked, /admin → Robot log shows a MIRROR line saying so.

## Notes

- **The robot runs inside `server.js` every 10 minutes.** If you would rather use cron:
  - set `run_robot: false` in `config.js`
  - add the cron line `*/10 * * * * cd /var/www/hubdesk && node cli.js tick >> /var/log/hubdesk.log 2>&1`
  - Do not use both.
- **No robot mails on Sundays.** This is built in.
- **The yellow tabs** (Hub Setup, Doers, Vehicle Master, Mail Rules …) are still edited in the hub Google Sheet. The server reads them again every 5 minutes. On `/admin` there is also a **Read yellow tabs again** button.
- **Run one server process only.** Do not use PM2 cluster mode. The robot also takes a MySQL lock, so two robots cannot run at the same time.
- **Backups:** `mysqldump brl_hub` daily, and `public/uploads/`.
- **Updating:** replace the files except `config.js` and `public/uploads/`, run `npm install`, then `pm2 restart hubdesk`. If `index.html` changed, bump `VER` in `public/sw.js` so phones get the new page.
