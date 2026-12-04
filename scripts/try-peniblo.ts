// 保存済みページで読み取り部品を試す確認用スクリプト
import { readFileSync } from "node:fs";
import { parsePenibloSchedule } from "../src/lib/ingest/peniblo";

const r = parsePenibloSchedule(readFileSync(process.argv[2] ?? "/tmp/peniblo_sk.html", "utf8"));
console.log("読み取り:", r.entries.length, "件／読み取れず:", r.skipped, "件");
for (const d of [0, 1, 2]) {
  const day = r.entries.filter((e) => e.dayOffset === d);
  console.log(`  ${d}日後: ${day.length}件／女優 ${new Set(day.map((e) => e.actressName)).size}人`);
}
console.log("都道府県:", new Set(r.entries.map((e) => e.prefCode)).size, "／画像あり:", r.entries.filter((e) => e.imageUrl).length);
console.log("時刻が読めた:", r.entries.filter((e) => e.startTime).length);
console.log(JSON.stringify(r.entries.slice(0, 3), null, 1));

// 表記が4通りある店名の分解を確認
import { parseShopTitle } from "../src/lib/ingest/peniblo";
console.log("\n--- 店名の分解 ---");
for (const t of [
  "スチームバス・ニューグランド ソープ(東京/新宿・歌舞伎町)",
  "萌えの隣人(新宿デリヘル)",
  "スイートミスト メンズエステ(東京都)",
  "Clair Tokyo（乃木アリサ）",
  "レゴリス東京",
  "CANNES TOKYO【カンヌトウキョウ】(渋谷デリヘル)",
]) console.log(t, "→", JSON.stringify(parseShopTitle(t)));
