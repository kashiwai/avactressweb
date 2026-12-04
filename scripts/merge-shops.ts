// 表記ゆれで重複している店舗を1つにまとめる
//   bun --env-file=.env.local scripts/merge-shops.ts        … 対象を一覧表示するだけ（変更しない）
//   bun --env-file=.env.local scripts/merge-shops.ts --apply … 実際にまとめる
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { shopKey } from "../src/lib/shop-key";

const { shops, enrollments, dataSources, users } = schema;
const client = postgres(process.env.DATABASE_URL!);
const db = drizzle(client, { schema });
const apply = process.argv.includes("--apply");

const all = await db.select().from(shops);

// 「都道府県 + 照合キー」が同じものを1組とする
const groups = new Map<string, typeof all>();
for (const s of all) {
  const k = `${s.prefCode}|${shopKey(s.name)}`;
  const g = groups.get(k);
  if (g) g.push(s);
  else groups.set(k, [s]);
}
const dups = [...groups.values()].filter((g) => g.length > 1);

console.log(`店舗 ${all.length}件 → まとめ後 ${groups.size}件（重複 ${all.length - groups.size}件・${dups.length}組）`);
if (dups.length === 0) {
  await client.end();
  process.exit(0);
}

let movedEnrollments = 0;
let removedShops = 0;
let mergedDuplicateEnrollments = 0;

for (const group of dups) {
  // 残すのは「在籍が多い → 情報が埋まっている → IDが小さい」の順で選ぶ
  const scored = await Promise.all(
    group.map(async (s) => {
      const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(enrollments).where(eq(enrollments.shopId, s.id));
      const filled = [s.officialUrl, s.phone, s.businessHours, s.area, s.genre, s.description].filter(Boolean).length;
      return { shop: s, enrollments: c?.n ?? 0, filled };
    }),
  );
  scored.sort((a, b) => b.enrollments - a.enrollments || b.filled - a.filled || a.shop.id - b.shop.id);
  const keep = scored[0].shop;
  const drop = scored.slice(1).map((x) => x.shop);

  console.log(`\n「${keep.name}」に寄せます（在籍${scored[0].enrollments}件）`);
  for (const d of drop) console.log(`   ← 「${d.name}」`);

  if (!apply) continue;

  for (const d of drop) {
    // 同じ女優が両方の店に在籍している場合は、寄せ先に既にある行を優先して重複を消す
    const moving = await db.select().from(enrollments).where(eq(enrollments.shopId, d.id));
    for (const m of moving) {
      const [exists] = await db
        .select({ id: enrollments.id })
        .from(enrollments)
        .where(and(eq(enrollments.shopId, keep.id), eq(enrollments.actressId, m.actressId)))
        .limit(1);
      if (exists) {
        // 出勤はすでに寄せ先に付いているものを使う。重複した在籍は消す
        await db.delete(enrollments).where(eq(enrollments.id, m.id));
        mergedDuplicateEnrollments++;
      } else {
        await db.update(enrollments).set({ shopId: keep.id, updatedAt: new Date() }).where(eq(enrollments.id, m.id));
        movedEnrollments++;
      }
    }
    // 取り込み元・お店アカウント・確認待ちの向き先も寄せ先へ付け替える
    await db.update(dataSources).set({ shopId: keep.id }).where(eq(dataSources.shopId, d.id));
    await db.update(users).set({ shopId: keep.id }).where(eq(users.shopId, d.id));
    await db.delete(shops).where(eq(shops.id, d.id));
    removedShops++;
  }

  // 寄せ先に足りない情報を、消す側から補う
  const fill: Partial<typeof shops.$inferInsert> = {};
  for (const key of ["officialUrl", "phone", "businessHours", "area", "genre", "description"] as const) {
    if (!keep[key]) {
      const from = drop.find((d) => d[key]);
      if (from) fill[key] = from[key];
    }
  }
  if (Object.keys(fill).length > 0) await db.update(shops).set({ ...fill, updatedAt: new Date() }).where(eq(shops.id, keep.id));
}

if (apply) {
  const [after] = await db.select({ n: sql<number>`count(*)::int` }).from(shops);
  console.log(`\n完了: 店舗 ${all.length}件 → ${after.n}件（削除 ${removedShops}件）`);
  console.log(`      在籍を付け替え ${movedEnrollments}件・重複していた在籍を統合 ${mergedDuplicateEnrollments}件`);
} else {
  console.log(`\n※ 一覧表示のみです。実際にまとめるには --apply を付けてください。`);
}

await client.end();