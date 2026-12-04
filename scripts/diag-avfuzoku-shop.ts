// お店のページの読み取りを実データで確かめる
//   bun scripts/diag-avfuzoku-shop.ts /tmp/tora.html <URL> [index]
import { readFileSync } from "node:fs";
import { parseShopPage, parseShopPageIndex } from "../src/lib/ingest/avfuzoku-shop";
import { shopKey } from "../src/lib/shop-key";

const p = parseShopPage(readFileSync(process.argv[2], "utf8"), process.argv[3]);
console.log(`店名「${p.shopName}」業種「${p.genre}」地域「${p.area}」都道府県 ${p.prefCode}`);
console.log(`対応 ${p.rows.length}件／女優名のみ ${p.actressOnly.length}件／案内リンク ${p.related}件／読めず ${p.skipped}件`);
const byShop = new Map<string, number>();
for (const r of p.rows) {
  const k = r.shopNameInRow || p.shopName;
  byShop.set(k, (byShop.get(k) ?? 0) + 1);
}
console.log("行に書かれたお店ごとの件数:");
for (const [k, c] of [...byShop].sort((a, b) => b[1] - a[1])) console.log(`  ${k}（照合キー ${shopKey(k)}）: ${c}件`);
const diff = p.rows.filter((r) => r.displayName !== r.actressName);
console.log(`源氏名と女優名が違うもの: ${diff.length}件／同じもの: ${p.rows.length - diff.length}件`);
if (process.argv[4] === "index") console.log("店舗ページ数:", parseShopPageIndex(readFileSync("/tmp/sm.html", "utf8")).length);
