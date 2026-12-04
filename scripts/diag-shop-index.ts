// お店のページの選別を確かめる
import { readFileSync } from "node:fs";
import { parseShopPageIndex } from "../src/lib/ingest/avfuzoku-shop";
const sm = readFileSync("/tmp/sm.html", "utf8");
const picked = parseShopPageIndex(sm);
const all = parseShopPageIndex(sm, { all: true });
console.log(`お店のページとして選んだ数: ${picked.length}／地域フォルダの全ページ: ${all.length}`);
console.log("虎の穴が入っているか:", picked.some((u) => u.includes("clubtoranoana")) ? "はい" : "いいえ");
const dirs = new Map<string, number>();
for (const u of picked) {
  const d = u.split("/")[3];
  dirs.set(d, (dirs.get(d) ?? 0) + 1);
}
for (const [d, c] of [...dirs].sort((a, b) => b[1] - a[1])) console.log(`  ${d}: ${c}件`);
