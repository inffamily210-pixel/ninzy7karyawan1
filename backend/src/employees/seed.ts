import { pool, query } from '../db';
import { EMPLOYEES } from './data';

export async function seed() {
  for (const e of EMPLOYEES) {
    // DO UPDATE on slug only so RETURNING works without overwriting user edits
    const [row] = await query<{ id: string }>(
      `INSERT INTO ai_employees(slug,name,avatar_url,department,job_description,personality,model)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id`,
      [e.slug, e.name, `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${e.slug}`, e.department, e.job, e.personality, e.model]);
    await query(
      `INSERT INTO employee_prompts(employee_id,version,system_prompt,is_active) VALUES($1,1,$2,true)
       ON CONFLICT (employee_id,version) DO NOTHING`, [row.id, e.prompt]);
  }
  console.log(`Seeded ${EMPLOYEES.length} employees`);
}

if (require.main === module) seed().catch(e => { console.error(e); process.exit(1); }).finally(() => pool.end());
