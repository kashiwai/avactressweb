// お客様からいただいた「店の掲載名 → AV女優名」の対応表をデータベースへ反映する。
//   bun --env-file=.env.local --conditions=react-server scripts/import-shop-name-map.ts          # 確認のみ
//   bun --env-file=.env.local --conditions=react-server scripts/import-shop-name-map.ts --apply  # 反映
//
// 虎の穴・風神会館は女の子を「最高傑作単体」のような掲載名で載せているため、
// 機械では誰だか読み取れない。この表はお客様が店の公開情報と突き合わせて
// 作られたものなので、取り込みより確かな情報として登録する。
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { actresses, enrollments, shops } from "../src/db/schema";
import { todayJst } from "../src/lib/dates";
import { shopKey } from "../src/lib/shop-key";
import { ensureShop } from "../src/lib/ingest/ensure-shop";
import { SHOP_NAME_MAP, shopNameMapCounts, type ShopNameMapEntry } from "../src/lib/ingest/shop-name-map";
import { normalizePersonName } from "../src/lib/ingest/normalize";

const apply = process.argv.includes("--apply");
const today = todayJst();
const NOTE = "お客様ご提供の対応表（店の掲載名とAV女優名）";

/**
 * 表の店名から、データベース上のお店を1つに決める。
 *
 * まず照合キー（表記ゆれを吸収した名前）で一致を探し、
 * 無ければ店名を含むお店の中で在籍が多いものを本体とみなす。
 * 都道府県は必ず合わせる（同じ店名が他県にもあるため）。
 */
const shopCache = new Map<string, { id: number; name: string; created: boolean } | null>();
async function resolveShop(e: ShopNameMapEntry): Promise<{ id: number; name: string; created: boolean } | null> {
  const cacheKey = `${e.prefCode}|${e.shopName}`;
  if (shopCache.has(cacheKey)) return shopCache.get(cacheKey) ?? null;

  const names = [e.shopName, ...(e.shopAliases ?? [])];

  // 1. 照合キーで一致するお店
  for (const n of names) {
    const exact = await db
      .select({ id: shops.id, name: shops.name })
      .from(shops)
      .where(and(eq(shops.prefCode, e.prefCode), eq(shops.matchKey, shopKey(n))))
      .limit(1);
    if (exact[0]) {
      const hit = { ...exact[0], created: false };
      shopCache.set(cacheKey, hit);
      return hit;
    }
  }

  // 2. 店名を含むお店のうち、在籍が多いもの
  for (const n of names) {
    const rows = (await db.execute<{ id: number; name: string; n: number }>(sql`
      select s.id, s.name, (select count(*)::int from enrollments e2 where e2.shop_id = s.id) as n
      from shops s
      where s.pref_code = ${e.prefCode} and s.name like ${`%${n}%`}
      order by n desc, s.id asc
      limit 1`)) as unknown as Array<{ id: number; name: string; n: number }>;
    if (rows[0]) {
      const hit = { id: rows[0].id, name: rows[0].name, created: false };
      shopCache.set(cacheKey, hit);
      return hit;
    }
  }

  // 3. それでも無ければ、いただいた表の内容でお店を作る。
  //    作らないと、その店の女の子（在籍）をどこにも載せられない
  if (!apply) {
    shopCache.set(cacheKey, null);
    return null;
  }
  const r = await ensureShop({ name: e.shopName, prefCode: e.prefCode, area: e.area, genre: e.genre, officialUrl: "" });
  const hit = { id: r.id, name: e.shopName, created: r.created };
  shopCache.set(cacheKey, hit);
  return hit;
}

/**
 * 女優名の索引。名前と別名の両方を、正規化した形から引けるようにする。
 *
 * 正規化はデータベース側でなく必ずこの関数（normalizePersonName）で行う。
 * データベース側で別の式を書くと、カタカナをひらがなに直す等の違いで
 * 同じ人を見つけられず、流すたびに女優を二重に作ってしまう。
 */
async function loadActressIndex(): Promise<Map<string, number>> {
  const rows = await db.select({ id: actresses.id, name: actresses.name, aliases: actresses.aliases }).from(actresses);
  const index = new Map<string, number>();
  for (const r of rows) {
    for (const n of [r.name, ...(r.aliases ?? [])]) {
      const key = normalizePersonName(n);
      if (key && !index.has(key)) index.set(key, r.id);
    }
  }
  return index;
}
const actressIndex = await loadActressIndex();

/** 女優を名前で探す。見つからなければ作る */
async function ensureActress(name: string, aliases: string[]): Promise<{ id: number; created: boolean }> {
  const key = normalizePersonName(name);
  const hitId = actressIndex.get(key) ?? aliases.map((a) => actressIndex.get(normalizePersonName(a))).find(Boolean);
  const found = hitId ? [{ id: hitId }] : [];
  if (found[0]) {
    if (aliases.length) {
      // 別名は足すだけ（既にあるものは重ねない）
      await db.execute(sql`
        update actresses
        set aliases = (
          select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
          from (select jsonb_array_elements_text(aliases) as x
                union select unnest(${sql.raw(`array[${aliases.map((a) => `'${a.replace(/'/g, "''")}'`).join(",")}]`)}::text[])) t
        ), updated_at = now()
        where id = ${found[0].id}`);
    }
    return { id: found[0].id, created: false };
  }
  const [row] = await db
    .insert(actresses)
    .values({ name, kana: "", aliases, isPublished: true })
    .returning({ id: actresses.id });
  // 作った人も索引に入れる（同じ名前が表に2回出てきても二重に作らない）
  actressIndex.set(key, row.id);
  for (const a of aliases) {
    const ak = normalizePersonName(a);
    if (ak && !actressIndex.has(ak)) actressIndex.set(ak, row.id);
  }
  return { id: row.id, created: true };
}

const counts = shopNameMapCounts();
console.log(`[name-map] 対応表 ${SHOP_NAME_MAP.length}件（${Object.entries(counts).map(([k, v]) => `${k} ${v}件`).join(" / ")}）`);
console.log(`[name-map] ${apply ? "反映します" : "確認のみ（--apply で反映）"}`);

// 表に出てくるお店が、データベース上のどのお店に当たるかを先に出しておく
const wantedShops = [...new Map(SHOP_NAME_MAP.map((e) => [`${e.prefCode}|${e.shopName}`, e])).values()];
const missingShops: string[] = [];
for (const w of wantedShops) {
  const s = await resolveShop(w);
  if (s) console.log(`[name-map] ${w.shopName}（${w.prefCode}）→ #${s.id} ${s.name}`);
  else {
    missingShops.push(`${w.shopName}（${w.prefCode}）`);
    console.log(`[name-map] ${w.shopName}（${w.prefCode}）に当たるお店が見つかりません（この分は飛ばします）`);
  }
}

let created = 0, linked = 0, updated = 0, already = 0, skipped = 0, actressCreated = 0, leftCount = 0, shopCreated = 0;
for (const e of SHOP_NAME_MAP) {
  const shop = await resolveShop(e);
  if (shop?.created) shopCreated++;
  if (!shop) { skipped++; continue; }
  if (e.status === "left") leftCount++;

  if (!apply) {
    const key = normalizePersonName(e.actressName);
    const hitId = actressIndex.get(key) ?? (e.aliases ?? []).map((a) => actressIndex.get(normalizePersonName(a))).find(Boolean);
    if (hitId) {
      const enr = await db
        .select({ id: enrollments.id, displayName: enrollments.shopDisplayName })
        .from(enrollments)
        .where(and(eq(enrollments.actressId, hitId), eq(enrollments.shopId, shop.id)))
        .limit(1);
      if (enr[0] && enr[0].displayName === e.displayName) already++;
      else if (enr[0]) updated++;
      else linked++;
    } else created++;
    continue;
  }

  const a = await ensureActress(e.actressName, e.aliases ?? []);
  if (a.created) actressCreated++;

  const [row] = await db
    .insert(enrollments)
    .values({
      actressId: a.id,
      shopId: shop.id,
      shopDisplayName: e.displayName,
      sourceUrl: e.sourceUrl,
      sourceNote: NOTE,
      verifiedAt: today,
      status: e.status,
    })
    .onConflictDoUpdate({
      // 同じ女優・同じ店の在籍は1件。掲載名・根拠・在籍状態を、いただいた表の内容で正とする
      target: [enrollments.actressId, enrollments.shopId],
      set: {
        shopDisplayName: e.displayName,
        sourceUrl: e.sourceUrl,
        sourceNote: NOTE,
        verifiedAt: today,
        status: e.status,
        updatedAt: new Date(),
      },
    })
    .returning({ id: enrollments.id });
  if (row) linked++;
}

console.log(
  apply
    ? `[name-map] 反映しました: 在籍 ${linked}件（うち退店 ${leftCount}件）/ 新しく作った女優 ${actressCreated}人 / 新しく作ったお店 ${shopCreated}店 / 飛ばした ${skipped}件`
    : `[name-map] 見込み: 新しく作る女優 ${created}人 / 在籍を新規登録 ${linked}件 / 掲載名を直す ${updated}件 / 変更なし ${already}件 / 飛ばす ${skipped}件（うち退店として扱う ${leftCount}件）`,
);
if (missingShops.length) console.log(`[name-map] お店が見つからなかった分: ${missingShops.join("、")}`);
process.exit(0);
