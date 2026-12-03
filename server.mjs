import { networkInterfaces } from 'node:os';
import { createApp } from './server/app.mjs';
import { openDatabase } from './server/database.mjs';
import { loadSourcePack } from './server/wire.mjs';
import { transaction } from './server/newsroom-db.mjs';

const port = Number(process.env.PORT ?? 4181);
const lan = process.argv.includes('--lan');
const addresses = lan ? Object.values(networkInterfaces()).flat()
  .filter(item => item.family === 'IPv4' && !item.internal).map(item => item.address) : [];
const db = openDatabase();
const preview = process.argv.includes('--preview');
if (!preview) transaction(db,()=>{
  if (!db.prepare("SELECT value FROM newsroom_meta WHERE key='wire-pack-v2'").get()) {
    loadSourcePack(db);
    db.prepare("INSERT INTO newsroom_meta VALUES('wire-pack-v2','1')").run();
  }
});
const server = createApp(db, { port, addresses, preview });
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Khabar at http://127.0.0.1:${port}/`);
  for (const address of addresses) console.log(`LAN edition: http://${address}:${port}/`);
});
