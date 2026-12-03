/* =====================================================================
   QuizGamer – bot World Records for the Season Specials
   ---------------------------------------------------------------------
   node seed-season-records.js --dry-run   show what would happen, writes nothing
   node seed-season-records.js             write the records

   Writes leaderboards/{season}-l3 = { topScore, topUsername }.
   That doc is what the game-info panel shows as "World Record" (#lb-highscore).
   Season games have no top-100 lists, so nothing else is needed.

   Safe to re-run: a record is only written if the current one is LOWER,
   so a real player who already beat the bot keeps their record.
   gradeGame does the same check, so players can still beat these.
   ===================================================================== */
"use strict";
const path = require("path");
const admin = require("firebase-admin");

// Edit freely. Usernames are taken from the bot pool in seed-bots.js.
const RECORDS = {
  "winter-l3": { topScore: 1212, topUsername: "winteriscoming" },
  "spring-l3": { topScore: 1298, topUsername: "wildflower" },
  "summer-l3": { topScore: 1424, topUsername: "Sunshine" },
  "autumn-l3": { topScore: 1311, topUsername: "Seasmoke" },
};

const DRY_RUN = process.argv.includes("--dry-run");

admin.initializeApp({
  credential: admin.credential.cert(require(path.join(__dirname, "serviceAccountKey.json"))),
});
const db = admin.firestore();

async function main() {
  for (const [gameId, rec] of Object.entries(RECORDS)) {
    const ref = db.collection("leaderboards").doc(gameId);
    const snap = await ref.get();
    const cur = snap.exists ? snap.data() : null;
    const curScore = cur?.topScore || 0;
    const label = `${gameId}: now ${curScore} (${cur?.topUsername || "-"})`;

    if (curScore >= rec.topScore) {
      console.log(`${label} -> keep, already >= ${rec.topScore}`);
      continue;
    }
    console.log(`${label} -> ${rec.topScore} (${rec.topUsername})${DRY_RUN ? "  [dry run]" : ""}`);
    if (!DRY_RUN) {
      await ref.set({ ...rec, updatedAt: new Date() }, { merge: true });
    }
  }
  console.log(DRY_RUN ? "\nDry run, nothing written." : "\nDone.");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
