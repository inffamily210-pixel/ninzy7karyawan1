import fs from 'fs';
import path from 'path';
import { pool } from './db';

(async () => {
  await pool.query(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  console.log('Schema applied');
  await pool.end();
})().catch(e => { console.error(e); process.exit(1); });
