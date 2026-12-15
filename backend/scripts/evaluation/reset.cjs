#!/usr/bin/env node
/**
 * Restores the evaluation data: empties the evaluation database (keeping the
 * official reference collections and every index) and seeds it again.
 *
 *   node scripts/evaluation/reset.cjs --date 2026-12-20 --yes
 *
 * This deletes EVERY document outside the reference collections, so point
 * backend/.env at the evaluation database (for example .../swp_evaluation),
 * not at a database with data you want to keep. Without --yes it only shows
 * what it would delete. Stripe test payments are made again, so the Stripe
 * dashboard keeps the old ones as history.
 *
 * Uploaded files (UPLOADS_DIR) are left in place; the new records point at
 * new files.
 */
'use strict';
const ctx = require('./lib/context.cjs');

const KEEP = new Set(['countries', 'cities', 'airports', 'attractions']);

async function main() {
  const a = ctx.args();
  const env = ctx.loadEnv();
  ctx.evaluationDate(a.date); // validate before deleting anything
  const db = await ctx.connect(env.mongoUri);
  try {
    const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((c) => c.name).filter((name) => !KEEP.has(name) && !name.startsWith('system.'));
    ctx.step(`Reset database "${db.databaseName}"`);
    for (const name of collections) {
      const count = await db.collection(name).countDocuments();
      if (a.yes) await db.collection(name).deleteMany({});
      ctx.log(`   ${a.yes ? 'emptied' : 'would empty'} ${name} (${count})`);
    }
    if (!a.yes) {
      ctx.log('\nNothing deleted. Run again with --yes to empty these collections and re-seed.');
      return;
    }
  } finally {
    await ctx.mongoose.disconnect();
  }
  // The running backend keeps nothing between requests, so seeding again
  // right away is safe.
  process.argv = [process.argv[0], process.argv[1], '--date', a.date];
  await require('./seed.cjs').main();
}

main().catch((error) => {
  console.error(`\nReset failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
