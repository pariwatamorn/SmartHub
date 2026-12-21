'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { openStore } = require('./db.js');
const { createApp } = require('./app.js');

const DB = process.env.SMARTHUB_DB || path.join(__dirname, '..', 'data', 'smarthub.db');
const HOST = process.env.HOST || '127.0.0.1', PORT = Number(process.env.PORT || 8080);
const loopback = ['127.0.0.1', '::1', 'localhost'].includes(HOST);
// นอก loopback ใช้ Secure cookie เสมอ เว้นแต่ปิดอย่างชัดเจน
const secureCookie = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE !== '0' : !loopback;

fs.mkdirSync(path.dirname(DB), { recursive: true, mode: 0o700 });
const store = openStore(DB);
const server = createApp(store, { secureCookie });
server.listen(PORT, HOST, () => {
  console.log(`SmartHub: http://${HOST}:${PORT} (db: ${DB})`);
  if (!store.q('SELECT 1 FROM users').get()) console.log('ยังไม่มีผู้ใช้ — รัน: npm run create-admin -- <username>');
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.close(() => { store.close(); process.exit(0); }); server.closeIdleConnections(); });
