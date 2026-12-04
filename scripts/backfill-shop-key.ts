// 既存の店舗に照合キーを埋め、重複が残っていればまとめる
//   bun --env-file=.env.local scripts/backfill-shop-key.ts        … 確認のみ
//   bun --env-file=.env.local scripts/backfill-shop-key.ts --apply … 実際に埋める
import postgres from "postgres";
import { shopKey } from "../src/lib/shop-key";

const sql = postgres(process.env.DATABASE_URL!);
const apply = process.argv.includes("--apply");

const shops = await sql<{ id: number; name: string; pref_code: number; match_key: string }[]>`
  select id, name, pref_code, match_key from shops order by id`;

// 都道府県 + 照合キーで束ねる
const groups = new Map<string, (typeof shops)[number][]>();
for (const s of shops) {
  const k = `${s.pref_code}|${shopKey(s.name)}`;
  groups.set(k, [...(groups.get(k) ?? []), s]);
}
const dups = [...groups.values()].filter((g) => g.length > 1);

console.log(`店舗 ${shops.length}件 → 照合キーで束ねると ${groups.size}件（重複 ${dups.length}組）`);
for (const d of dups.slice(0, 10)) console.log("  重複:", d.map((x) => x.name).join(" / "));

if (!apply) {
  console.log("\n※ 確認のみです。実際に埋めるには --apply を付けてください。");
  await sql.end();
  process.exit(0);
}

// 重複を先にまとめる（在籍の多い方へ寄せる）
let merged = 0;
for (const group of dups) {
  const counts = await Promise.all(
    group.map(async (s) => {
      const [c] = await sql<{ n: number }[]>`select count(*)::int n from enrollments where shop_id = ${s.id}`;
      return { s, n: c.n };
    }),
  );
  counts.sort((a, b) => b.n - a.n || a.s.id - b.s.id);
  const keep = counts[0].s;
  for (const { s: d } of counts.slice(1)) {
    await sql`update enrollments e set shop_id = ${keep.id} where e.shop_id = ${d.id}
      and not exists (select 1 from enrollments k where k.shop_id = ${keep.id} and k.actress_id = e.actress_id)`;
    await sql`delete from enrollments where shop_id = ${d.id}`;
    await sql`update data_sources set shop_id = ${keep.id} where shop_id = ${d.id}`;
    await sql`update users set shop_id = ${keep.id} where shop_id = ${d.id}`;
    await sql`delete from shops where id = ${d.id}`;
    merged++;
  }
}

// 全件に照合キーを埋める
let filled = 0;
const remaining = await sql<{ id: number; name: string }[]>`select id, name from shops`;
for (const s of remaining) {
  await sql`update shops set match_key = ${shopKey(s.name)} where id = ${s.id}`;
  filled++;
}

const [after] = await sql<{ n: number }[]>`select count(*)::int n from shops`;
const [empty] = await sql<{ n: number }[]>`select count(*)::int n from shops where match_key = ''`;
console.log(`\n完了: まとめた店舗 ${merged}件 → 残り ${after.n}件／照合キーを埋めた ${filled}件（空のまま: ${empty.n}件）`);

await sql.end();
