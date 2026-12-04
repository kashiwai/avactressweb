// 店名に地域が入っているお店の都道府県を直す
//   例: 「CLUB虎の穴 難波店」が東京として登録されていたら大阪に直す
//
//   bun --env-file=.env.local scripts/fix-shop-pref.ts         … 対象を一覧表示するだけ
//   bun --env-file=.env.local scripts/fix-shop-pref.ts --apply … 実際に直す
//
// 直した結果、同じ都道府県に同じ店名のお店ができてしまう場合は、在籍を寄せて1つにまとめる。
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { shopKey } from "../src/lib/shop-key";
import { branchAreaInName, prefCodeOfArea } from "../src/lib/ingest/avfuzoku";
import { prefName } from "../src/lib/prefectures";

const { shops, enrollments, dataSources, users, candidateGirls } = schema;
const client = postgres(process.env.DATABASE_URL!);
const db = drizzle(client, { schema });
const apply = process.argv.includes("--apply");

const all = await db.select().from(shops);
const byPrefKey = new Map<string, number>();
for (const s of all) byPrefKey.set(`${s.prefCode}|${s.matchKey}`, s.id);

type Target = { id: number; name: string; from: number; to: number; area: string };
const targets: Target[] = [];
for (const s of all) {
  const branch = branchAreaInName(s.name);
  const to = branch ? prefCodeOfArea(branch) : null;
  if (!to || to === s.prefCode) continue;
  targets.push({ id: s.id, name: s.name, from: s.prefCode, to, area: branch });
}

console.log(`お店 ${all.length}件のうち、店名の地域と都道府県が合わないもの ${targets.length}件`);
for (const t of targets.slice(0, 40)) {
  const clash = byPrefKey.get(`${t.to}|${shopKey(t.name)}`);
  console.log(`  ${t.name}：${prefName(t.from)} → ${prefName(t.to)}（${t.area}）${clash ? `※ 移動先に同じお店あり(id ${clash})` : ""}`);
}
if (targets.length > 40) console.log(`  ...ほか ${targets.length - 40}件`);

if (!apply) {
  console.log(`\n※ 一覧表示のみです。実際に直すには --apply を付けてください。`);
  await client.end();
  process.exit(0);
}

let updated = 0;
let merged = 0;
let movedEnrollments = 0;
let droppedDuplicateEnrollments = 0;

for (const t of targets) {
  const key = shopKey(t.name);
  const keepId = byPrefKey.get(`${t.to}|${key}`);
  if (keepId && keepId !== t.id) {
    // 移動先に同じお店がすでにある → 在籍を寄せて、こちらのお店は消す
    const moving = await db.select().from(enrollments).where(eq(enrollments.shopId, t.id));
    for (const m of moving) {
      const [exists] = await db
        .select({ id: enrollments.id })
        .from(enrollments)
        .where(and(eq(enrollments.shopId, keepId), eq(enrollments.actressId, m.actressId)))
        .limit(1);
      if (exists) {
        await db.delete(enrollments).where(eq(enrollments.id, m.id));
        droppedDuplicateEnrollments++;
      } else {
        await db.update(enrollments).set({ shopId: keepId, updatedAt: new Date() }).where(eq(enrollments.id, m.id));
        movedEnrollments++;
      }
    }
    await db.update(dataSources).set({ shopId: keepId }).where(eq(dataSources.shopId, t.id));
    await db.update(users).set({ shopId: keepId }).where(eq(users.shopId, t.id));
    await db.delete(shops).where(eq(shops.id, t.id));
    byPrefKey.delete(`${t.from}|${key}`);
    merged++;
  } else {
    await db
      .update(shops)
      .set({ prefCode: t.to, area: t.area || prefName(t.to), updatedAt: new Date() })
      .where(eq(shops.id, t.id));
    byPrefKey.delete(`${t.from}|${key}`);
    byPrefKey.set(`${t.to}|${key}`, t.id);
    updated++;
  }
}

// 確認待ちの都道府県も、店名から直せるものは直す（突き合わせの精度に関わる）
let fixedCandidates = 0;
const pending = await db.select().from(candidateGirls);
for (const c of pending) {
  const cb = branchAreaInName(c.shopName);
  const to = cb ? prefCodeOfArea(cb) : null;
  if (!to || to === c.prefCode) continue;
  await db.update(candidateGirls).set({ prefCode: to }).where(eq(candidateGirls.id, c.id));
  fixedCandidates++;
}

const [after] = await db.select({ n: sql<number>`count(*)::int` }).from(shops);
console.log(`\n完了: 都道府県を直した ${updated}件・既存のお店へ寄せた ${merged}件`);
console.log(`      在籍を付け替え ${movedEnrollments}件・重複していた在籍を消した ${droppedDuplicateEnrollments}件`);
console.log(`      確認待ちの都道府県を直した ${fixedCandidates}件`);
console.log(`      お店 ${all.length}件 → ${after.n}件`);

await client.end();
