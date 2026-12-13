// Copies auth users from the live auth database into a branch copy, so local
// testing can sign up new accounts against the branch.
import { Pool } from "pg";

const source = new Pool({ connectionString: process.env.SOURCE_DB_URL, max: 1 });
const target = new Pool({ connectionString: process.env.TARGET_DB_URL, max: 1 });
try {
  const rows = await source.query(
    `select id, name, email, "emailVerified", image, "createdAt", "updatedAt", role, banned, "banReason", "banExpires"
     from neon_auth."user"`,
  );
  let copied = 0;
  for (const u of rows.rows) {
    const result = await target.query(
      `insert into neon_auth."user" (id, name, email, "emailVerified", image, "createdAt", "updatedAt", role, banned, "banReason", "banExpires")
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       on conflict (id) do update set email = excluded.email, name = excluded.name, "updatedAt" = excluded."updatedAt"`,
      [u.id, u.name, u.email, u.emailVerified, u.image, u.createdAt, u.updatedAt, u.role, u.banned, u.banReason, u.banExpires],
    );
    copied += result.rowCount ?? 0;
  }
  console.log(`source users ${rows.rowCount}, written to target ${copied}`);
} finally {
  await source.end();
  await target.end();
}
