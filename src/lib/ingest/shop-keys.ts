// お店の照合キー（表記ゆれを吸収した名前）を埋め、重複したお店を1つにまとめ、
// 最後に「同じ都道府県に同じお店は1つだけ」という制約を付ける。
//
// 本番の入れ替えでは、お店が何千件もある状態から始まるため、次の順で進める必要がある:
//   1. 照合キーを埋める
//   2. 重複したお店をまとめる（在籍・出勤を寄せる）
//   3. 一意の制約を付ける
// この順を守らないと、照合キーが空のまま重複して制約が作れない。
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { shopKey } from "../shop-key";

export type ShopKeyResult = {
  shops: number;
  filled: number;
  duplicateGroups: number;
  mergedShops: number;
  movedEnrollments: number;
  droppedEnrollments: number;
  uniqueIndexReady: boolean;
  remainingDuplicates: number;
  errors: string[];
};

type ShopRow = { id: number; name: string; pref_code: number; match_key: string };

/** ひらがな・カタカナ・長音だけで出来ているか（読みがなかどうか） */
const isKanaOnly = (s: string) => s.length > 0 && /^[ぁ-んァ-ヶー・\s]+$/.test(s);
/** 英字・数字・記号だけで出来ているか（日本語を含まないか） */
const isLatinOnly = (s: string) => s.length > 0 && /^[A-Za-z0-9&'’\-.\s]+$/.test(s);

/**
 * 「X（Y）」の形の店名から、同じお店の別表記を探す。
 *
 * 括弧つきの店名は「X と Y は同じ店」と書いてあるのと同じなので、
 * 同じ都道府県にある X・Y と同じ名前のお店を同じお店として返す。
 *   「EXE（エグゼ）」    → EXE と エグゼ の両方
 *   「聖女(マリア)」     → 聖女
 *   「Rothenburg（ローテンブルク）」→ ローテンブルク
 *
 * 括弧の中が読みがなでないときは、括弧の中では探さない。
 * 「奥鉄オクテツ東京店（デリヘル市場）」の「デリヘル市場」は掲載元の名前で、
 * 同名のお店があっても別の店だから。
 */
function aliasGroupsOf(s: ShopRow, all: ShopRow[]): ShopRow[][] {
  const m = s.name.match(/^(.+?)\s*[（(]([^（()）]+)[）)]\s*$/);
  if (!m) return [];
  const base = m[1].trim();
  const paren = m[2].trim();
  if (!base) return [];

  const wanted = [shopKey(base)];
  // 括弧の中は「英字の店名に読みがなを添えた」形のときだけ使う
  if (paren && isKanaOnly(paren) && isLatinOnly(base)) wanted.push(shopKey(paren));

  const found = all.filter((x) => x.id !== s.id && x.pref_code === s.pref_code && wanted.includes(shopKey(x.name)));
  return found.length ? [found] : [];
}

/**
 * 照合キーを埋めて重複をまとめる。dry を渡すと数えるだけで変更しない。
 * 何度流しても同じ結果になる（途中で止まっても続きから進められる）。
 */
export async function syncShopKeys(opts: { dry?: boolean; limitGroups?: number } = {}): Promise<ShopKeyResult> {
  const result: ShopKeyResult = {
    shops: 0,
    filled: 0,
    duplicateGroups: 0,
    mergedShops: 0,
    movedEnrollments: 0,
    droppedEnrollments: 0,
    uniqueIndexReady: false,
    remainingDuplicates: 0,
    errors: [],
  };

  const rows = await db.execute<{ id: number; name: string; pref_code: number; match_key: string }>(
    sql`select id, name, pref_code, match_key from shops order by id`,
  );
  const shops = rows as unknown as Array<{ id: number; name: string; pref_code: number; match_key: string }>;
  result.shops = shops.length;

  // 1. 照合キーが入っていない・古いものを埋める
  if (!opts.dry) {
    // 照合キーの決め方を良くすると、別の店だった2件が同じキーになる。
    // 一意の制約が付いたままだと書き換えの途中で必ず失敗するため、先に外す。
    // まとめ終わった後（手順3）に付け直す
    const needsRefill = shops.some((s) => s.match_key !== shopKey(s.name));
    if (needsRefill) await db.execute(sql`drop index if exists shops_pref_matchkey_uq`);

    for (const s of shops) {
      const key = shopKey(s.name);
      if (s.match_key === key) continue;
      await db.execute(sql`update shops set match_key = ${key}, updated_at = now() where id = ${s.id}`);
      s.match_key = key;
      result.filled++;
    }
  } else {
    result.filled = shops.filter((s) => s.match_key !== shopKey(s.name)).length;
  }

  // 2. 「都道府県 + 照合キー」が同じお店を束ねる
  const groups = new Map<string, typeof shops>();
  for (const s of shops) {
    const k = `${s.pref_code}|${shopKey(s.name)}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }

  // 2-b. 括弧つきの店名を手がかりに、同じお店の別表記を同じ組に入れる。
  //   「EXE（エグゼ）」は「EXE と エグゼ は同じ店」と書いてあるのと同じなので、
  //   EXE・エグゼ・EXE（エグゼ）の3件を1つの組にまとめる。
  //   これが無いと、カタカナと英字の表記違いが別の店として残り、
  //   同じ女優が同じ時刻に3店に出ているように見えてしまう。
  for (const s of shops) {
    for (const g of aliasGroupsOf(s, shops)) {
      const k = `${s.pref_code}|${shopKey(s.name)}`;
      const head = groups.get(k);
      if (!head) continue;
      // 別表記の組を、この店の組へ寄せる（同じ店を2回入れない）
      const merged = [...head];
      for (const x of g) if (!merged.some((m) => m.id === x.id)) merged.push(x);
      groups.set(k, merged);
      // 寄せた側の組からは外す（二重にまとめようとして失敗しないように）
      for (const x of g) {
        const xk = `${x.pref_code}|${shopKey(x.name)}`;
        if (xk === k) continue;
        const rest = (groups.get(xk) ?? []).filter((m) => m.id !== x.id);
        if (rest.length) groups.set(xk, rest);
        else groups.delete(xk);
      }
    }
  }

  const dups = [...groups.values()].filter((g) => g.length > 1);
  result.duplicateGroups = dups.length;

  if (!opts.dry) {
    const targets = opts.limitGroups ? dups.slice(0, opts.limitGroups) : dups;
    for (const group of targets) {
      try {
        // 残すのは在籍が多いお店（情報が集まっている方）
        const counted: Array<{ id: number; n: number }> = [];
        for (const s of group) {
          const r = (await db.execute<{ n: number }>(
            sql`select count(*)::int as n from enrollments where shop_id = ${s.id}`,
          )) as unknown as Array<{ n: number }>;
          counted.push({ id: s.id, n: r[0]?.n ?? 0 });
        }
        counted.sort((a, b) => b.n - a.n || a.id - b.id);
        const keep = counted[0].id;

        for (const d of counted.slice(1)) {
          // 寄せ先に同じ女優の在籍が無いものだけ移す
          const moved = (await db.execute<{ n: number }>(sql`
            with moved as (
              update enrollments e set shop_id = ${keep}, updated_at = now()
              where e.shop_id = ${d.id}
                and not exists (select 1 from enrollments k where k.shop_id = ${keep} and k.actress_id = e.actress_id)
              returning 1
            ) select count(*)::int as n from moved`)) as unknown as Array<{ n: number }>;
          result.movedEnrollments += moved[0]?.n ?? 0;

          // 寄せ先に既にある分（重複）は消す。出勤も一緒に消える
          const dropped = (await db.execute<{ n: number }>(sql`
            with gone as (delete from enrollments where shop_id = ${d.id} returning 1)
            select count(*)::int as n from gone`)) as unknown as Array<{ n: number }>;
          result.droppedEnrollments += dropped[0]?.n ?? 0;

          await db.execute(sql`update data_sources set shop_id = ${keep} where shop_id = ${d.id}`);
          await db.execute(sql`update users set shop_id = ${keep} where shop_id = ${d.id}`);
          await db.execute(sql`delete from shops where id = ${d.id}`);
          result.mergedShops++;
        }
      } catch (e) {
        result.errors.push(`お店をまとめられませんでした：${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // 3. 重複が残っていなければ一意の制約を付ける
  const left = (await db.execute<{ n: number }>(sql`
    select count(*)::int as n from (
      select pref_code, match_key from shops group by pref_code, match_key having count(*) > 1
    ) t`)) as unknown as Array<{ n: number }>;
  result.remainingDuplicates = left[0]?.n ?? 0;

  if (!opts.dry && result.remainingDuplicates === 0) {
    try {
      await db.execute(
        sql`create unique index if not exists shops_pref_matchkey_uq on shops using btree (pref_code, match_key)`,
      );
      result.uniqueIndexReady = true;
    } catch (e) {
      result.errors.push(`一意の制約を付けられませんでした：${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    const has = (await db.execute<{ n: number }>(sql`
      select count(*)::int as n from pg_indexes where indexname = 'shops_pref_matchkey_uq'`)) as unknown as Array<{
      n: number;
    }>;
    result.uniqueIndexReady = (has[0]?.n ?? 0) > 0;
  }

  return result;
}
