// 対応表の中身を検算する（データベースには触らない）
import { SHOP_NAME_MAP, shopNameMapCounts } from "../src/lib/ingest/shop-name-map";

console.log("件数:", JSON.stringify(shopNameMapCounts()), "合計", SHOP_NAME_MAP.length);
console.log("在籍中:", SHOP_NAME_MAP.filter((e) => e.status === "active").length, "/ 退店:", SHOP_NAME_MAP.filter((e) => e.status === "left").length);

const dup = new Map<string, number>();
for (const e of SHOP_NAME_MAP) {
  const k = `${e.shopName}|${e.prefCode}|${e.displayName}`;
  dup.set(k, (dup.get(k) ?? 0) + 1);
}
const dups = [...dup].filter(([, n]) => n > 1).map(([k]) => k);
console.log("同じ店で掲載名が重複:", dups.length ? dups.join(", ") : "なし");

console.log("--- 店ごとの人数 ---");
const shopCount = new Map<string, number>();
for (const e of SHOP_NAME_MAP) {
  const k = `${e.shopName}(${e.prefCode})`;
  shopCount.set(k, (shopCount.get(k) ?? 0) + 1);
}
for (const [k, v] of shopCount) console.log(` ${k}: ${v}人`);

console.log("--- 複数店に出る女優 ---");
const byName = new Map<string, string[]>();
for (const e of SHOP_NAME_MAP) {
  byName.set(e.actressName, [...(byName.get(e.actressName) ?? []), `${e.shopName}:${e.displayName}${e.status === "left" ? "(退店)" : ""}`]);
}
for (const [n, v] of byName) if (v.length > 1) console.log(` ${n} → ${v.join(" / ")}`);

const bad = SHOP_NAME_MAP.filter((e) => !/^https:\/\//.test(e.sourceUrl));
console.log("URLの形:", bad.length ? `崩れ ${bad.length}件` : "すべて正常");
process.exit(0);
