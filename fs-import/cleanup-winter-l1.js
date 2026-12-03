/* =====================================================================
   QuizGamer – remove leftovers from the old "winter-l1" season setup
   (season specials now run as Tier 3: winter-l3)
   ---------------------------------------------------------------------
   node cleanup-winter-l1.js --dry-run   list what would be deleted
   node cleanup-winter-l1.js             delete it

   Deletes:
     questions/winter-l1-*
     answerKeys/winter-l1-*
     leaderboards/winter-l1, lbTop/*-winter-l1, lbBotRanks/*-winter-l1 (if any)
   Never touches users or anything named winter-l3.
   ===================================================================== */
"use strict";
const path = require("path");
const admin = require("firebase-admin");

const OLD = "winter-l1";
const DRY_RUN = process.argv.includes("--dry-run");

admin.initializeApp({
  credential: admin.credential.cert(require(path.join(__dirname, "serviceAccountKey.json"))),
});
const db = admin.firestore();
const ID = admin.firestore.FieldPath.documentId();

// all docs whose id starts with prefix
async function byPrefix(col, prefix) {
  const snap = await db.collection(col).where(ID, ">=", prefix).where(ID, "<", prefix + "").get();
  return snap.docs.map((d) => d.ref);
}

async function main() {
  const refs = [
    ...(await byPrefix("questions", `${OLD}-q`)),
    ...(await byPrefix("answerKeys", `${OLD}-q`)),
  ];
  for (const col of ["leaderboards", "lbTop", "lbBotRanks"]) {
    const snap = await db.collection(col).get();
    snap.docs.filter((d) => d.id === OLD || d.id.endsWith(`-${OLD}`)).forEach((d) => refs.push(d.ref));
  }

  const count = {};
  refs.forEach((r) => { const c = r.parent.id; count[c] = (count[c] || 0) + 1; });
  console.log("Found:", count);
  refs.filter((r) => !r.id.includes("-q")).forEach((r) => console.log("  " + r.path));

  if (DRY_RUN || !refs.length) {
    console.log(refs.length ? "\nDry run, nothing deleted." : "\nNothing to delete.");
    return;
  }
  let batch = db.batch(); let n = 0;
  for (const r of refs) {
    batch.delete(r);
    if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
  }
  await batch.commit();
  console.log(`\nDeleted ${n} docs.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
