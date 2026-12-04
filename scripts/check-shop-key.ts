// 店名の照合キーが、データベース側とプログラム側で一致するか確かめる
//   bun --env-file=.env.local scripts/check-shop-key.ts
import postgres from "postgres";
import { shopKey } from "../src/lib/shop-key";

const sql = postgres(process.env.DATABASE_URL!);
const rows = await sql<{ name: string; db_key: string }[]>`
  select name, lower(regexp_replace(translate(name,
    'ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ０１２３４５６７８９',
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'),
    '[[:space:]　－―‐~〜～・.,、。''"&＆-]', '', 'g')) as db_key
  from shops`;

let mismatch = 0;
for (const r of rows) {
  if (r.db_key !== shopKey(r.name)) {
    if (mismatch < 8) console.log("不一致:", JSON.stringify(r.name), "| DB側=", r.db_key, "| プログラム側=", shopKey(r.name));
    mismatch++;
  }
}
console.log(`店舗 ${rows.length}件中、照合キーが食い違ったもの: ${mismatch}件`);

// まとめ漏れが残っていないかも確認する
const keys = new Map<string, string[]>();
for (const r of rows) {
  const k = shopKey(r.name);
  keys.set(k, [...(keys.get(k) ?? []), r.name]);
}
const dups = [...keys.values()].filter((v) => v.length > 1);
console.log(`同じ照合キーの店舗（都道府県は問わない）: ${dups.length}組`);
for (const d of dups.slice(0, 5)) console.log("  ", d.join(" / "));

await sql.end();
