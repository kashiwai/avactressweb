// 提携先の取り込みで、件数が合わないときの原因調べ
//   bun scripts/diag-peniblo.ts /tmp/pb2.html
import { readFileSync } from "node:fs";
import { parsePenibloSchedule } from "../src/lib/ingest/peniblo";

const r = parsePenibloSchedule(readFileSync(process.argv[2] ?? "/tmp/pb2.html", "utf8"));
console.log(`読み取り全体: ${r.entries.length}件／読み取れず: ${r.skipped}件`);

for (const d of [0, 1, 2]) {
  const day = r.entries.filter((e) => e.dayOffset === d);
  const names = new Set(day.map((e) => e.actressName));
  console.log(`  ${d}日後: ${day.length}件／女優${names.size}人`);
}

const d0 = r.entries.filter((e) => e.dayOffset === 0);
console.log(`\n本日分の内訳:`);
console.log(`  都道府県が不明: ${d0.filter((e) => !e.prefCode).length}件`);
console.log(`  店名が空: ${d0.filter((e) => !e.shopName).length}件`);
console.log(`  時刻が読めない: ${d0.filter((e) => !e.startTime).length}件`);

// 同じ女優が複数の店に出ている場合、在籍は別々でも女優数は1人に見える
const byName = new Map<string, number>();
for (const e of d0) byName.set(e.actressName, (byName.get(e.actressName) ?? 0) + 1);
const multi = [...byName.entries()].filter(([, n]) => n > 1);
console.log(`  複数店に出ている女優: ${multi.length}人`);
for (const [n, c] of multi.slice(0, 5)) console.log(`    ${n}: ${c}店`);
