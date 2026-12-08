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
import { SHOP_NAME_MAP, shopNameMapCounts, type ShopNameMapEntry } from "../src/lib/ingest/shop-name-map";
import { normalizePersonName } from "../src/lib/ingest/normalize";

const apply = process.argv.includes("--apply");
const today = todayJst();
const NOTE = "お客様ご提供の対応表（店の掲載名とAV女優名）";

/** この表の店が、データベース上のどのお店に当たるか */
const SHOP_PATTERNS: Record<ShopNameMapEntry["shop"], { like: string; prefCode: number }> = {
  // 虎の穴（東京・CLUB 虎の穴）。難波店・福岡店は別の店なので東京に限る
  虎の穴: { like: "%虎の穴%", prefCode: 13 },
  風神会館: { like: "%風神会館%", prefCode: 13 },
};

/** 掲載名の店を1つに決める。在籍が多い方を本体とみなす */
async function resolveShop(shop: ShopNameMapEntry["shop"]): Promise<{ id: number; name: string } | null> {
  const p = SHOP_PATTERNS[shop];
  const rows = (await db.execute<{ id: number; name: string; n: number }>(sql`
    select s.id, s.name, (select count(*)::int from enrollments e where e.shop_id = s.id) as n
    from shops s
    where s.pref_code = ${p.prefCode} and s.name like ${p.like}
    order by n desc, s.id asc
    limit 1`)) as unknown as Array<{ id: number; name: string; n: number }>;
  return rows[0] ? { id: rows[0].id, name: rows[0].name } : null;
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

const shopIds = new Map<ShopNameMapEntry["shop"], { id: number; name: string }>();
for (const key of Object.keys(SHOP_PATTERNS) as Array<ShopNameMapEntry["shop"]>) {
  const s = await resolveShop(key);
  if (s) {
    shopIds.set(key, s);
    console.log(`[name-map] ${key} → #${s.id} ${s.name}`);
  } else {
    console.log(`[name-map] ${key} に当たるお店が見つかりません（この分は飛ばします）`);
  }
}

let created = 0, linked = 0, updated = 0, already = 0, skipped = 0, actressCreated = 0;
for (const e of SHOP_NAME_MAP) {
  const shop = shopIds.get(e.shop);
  if (!shop) { skipped++; continue; }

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
      status: "active",
    })
    .onConflictDoUpdate({
      // 同じ女優・同じ店の在籍は1件。掲載名と根拠を、いただいた表の内容で正とする
      target: [enrollments.actressId, enrollments.shopId],
      set: {
        shopDisplayName: e.displayName,
        sourceUrl: e.sourceUrl,
        sourceNote: NOTE,
        verifiedAt: today,
        status: "active",
        updatedAt: new Date(),
      },
    })
    .returning({ id: enrollments.id });
  if (row) linked++;
}

console.log(
  apply
    ? `[name-map] 反映しました: 在籍 ${linked}件 / 新しく作った女優 ${actressCreated}人 / 飛ばした ${skipped}件`
    : `[name-map] 見込み: 新しく作る女優 ${created}人 / 在籍を新規登録 ${linked}件 / 掲載名を直す ${updated}件 / 変更なし ${already}件 / 飛ばす ${skipped}件`,
);
process.exit(0);
