// avfuzoku-soap-deli.com の「お店ごとのページ」を巡回して、源氏名 → 女優名 の対応を取り込む。
//
// このサイトのお店のページだけに載っている情報:
//   お店の掲載では「最高傑作単体」という名前で、その人が藤森里穂さんだと書かれている。
//   この対応が無いと、お店の一覧を見ても誰なのか分からない。
import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { actresses, enrollments } from "@/db/schema";
import { todayJst } from "../dates";
import { AVFUZOKU_ORIGIN, branchAreaInName, prefCodeOfArea } from "./avfuzoku";
import { SHOP_DIR_AREA, parseShopPage, parseShopPageIndex, type ShopGirlRow } from "./avfuzoku-shop";
import { ensureShop } from "./ensure-shop";
import { normalizeName } from "./name-match";
import { USER_AGENT, checkRobots } from "./robots";

export const AVFUZOKU_SITEMAP = `${AVFUZOKU_ORIGIN}/sitemap.html`;

export type ShopRunResult = {
  /** 見つかったお店のページ数 */
  pages: number;
  /** 実際に読めたページ数 */
  pagesRead: number;
  /** 読み取れた「源氏名＝女優名」の対応の件数 */
  rows: number;
  /** 女優名だけが書かれていた行の件数 */
  actressOnly: number;
  /** 読めなかった行の件数 */
  skipped: number;
  appliedEnrollments: number;
  createdActresses: number;
  createdShops: number;
  /** 源氏名が女優名と違っていたもの（このサイトの一番の価値） */
  renamed: number;
  aliasesFilled: number;
  errors: string[];
};

async function getHtml(url: string): Promise<string> {
  const robots = await checkRobots(url);
  if (!robots.allowed) throw new Error(`${robots.reason}（${url}）`);
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`取得に失敗しました（HTTP ${res.status}：${url}）`);
  return res.text();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 女優の索引。名前の表記ゆれを吸収した形で引ける */
type ActressIndex = Map<string, { id: number; aliases: string[] }>;

async function loadActressIndex(): Promise<ActressIndex> {
  const rows = await db.select({ id: actresses.id, name: actresses.name, aliases: actresses.aliases }).from(actresses);
  const map: ActressIndex = new Map();
  for (const r of rows) {
    const k = normalizeName(r.name);
    if (k && !map.has(k)) map.set(k, { id: r.id, aliases: r.aliases });
    // 別名でも引けるようにする（古い芸名で探されるため）
    for (const a of r.aliases) {
      const ka = normalizeName(a);
      if (ka && !map.has(ka)) map.set(ka, { id: r.id, aliases: r.aliases });
    }
  }
  return map;
}

/** 女優を用意する。読みと別名は、空いているときだけ補う（運営者が直した内容を上書きしない） */
async function ensureActress(
  index: ActressIndex,
  name: string,
  kana: string,
  aliases: string[],
  result: ShopRunResult,
): Promise<number> {
  const key = normalizeName(name);
  const found = index.get(key);
  if (found) {
    const add = aliases.filter((a) => a && !found.aliases.includes(a) && normalizeName(a) !== key);
    if (add.length > 0) {
      const merged = [...found.aliases, ...add];
      await db.update(actresses).set({ aliases: merged, updatedAt: new Date() }).where(eq(actresses.id, found.id));
      found.aliases = merged;
      for (const a of add) {
        const ka = normalizeName(a);
        if (ka && !index.has(ka)) index.set(ka, found);
      }
      result.aliasesFilled += add.length;
    }
    // 読みは空のときだけ入れる（運営者が直した読みを上書きしない）
    if (kana) {
      await db
        .update(actresses)
        .set({ kana, updatedAt: new Date() })
        .where(and(eq(actresses.id, found.id), eq(actresses.kana, "")));
    }
    return found.id;
  }
  const [row] = await db
    .insert(actresses)
    .values({ name, kana, aliases: aliases.filter((a) => normalizeName(a) !== key) })
    .returning({ id: actresses.id });
  const entry = { id: row.id, aliases };
  index.set(key, entry);
  for (const a of aliases) {
    const ka = normalizeName(a);
    if (ka && !index.has(ka)) index.set(ka, entry);
  }
  result.createdActresses++;
  return row.id;
}

/**
 * お店のページを巡回して取り込む。
 * limit と offset でページの範囲を区切れる（1回の実行時間の上限に収めるため）
 */
export async function runAvfuzokuShops(
  opts: { limit?: number; offset?: number; dry?: boolean } = {},
): Promise<ShopRunResult> {
  const today = todayJst();
  const result: ShopRunResult = {
    pages: 0,
    pagesRead: 0,
    rows: 0,
    actressOnly: 0,
    skipped: 0,
    appliedEnrollments: 0,
    createdActresses: 0,
    createdShops: 0,
    renamed: 0,
    aliasesFilled: 0,
    errors: [],
  };

  const urls = parseShopPageIndex(await getHtml(AVFUZOKU_SITEMAP));
  result.pages = urls.length;
  if (urls.length === 0) throw new Error("お店のページを1件も見つけられませんでした。掲載元の作りが変わった可能性があります");

  const from = opts.offset ?? 0;
  const targets = urls.slice(from, opts.limit ? from + opts.limit : undefined);
  const index = opts.dry ? new Map<string, { id: number; aliases: string[] }>() : await loadActressIndex();

  for (const url of targets) {
    try {
      await sleep(1200); // 掲載元に負担をかけない間隔
      const page = parseShopPage(await getHtml(url), url);
      result.pagesRead++;
      result.rows += page.rows.length;
      result.actressOnly += page.actressOnly.length;
      result.skipped += page.skipped;
      result.renamed += page.rows.filter((r) => normalizeName(r.displayName) !== normalizeName(r.actressName)).length;
      if (opts.dry) continue;

      const prefCode = page.prefCode;
      if (!prefCode) {
        result.errors.push(`地域が分からないため見送りました：${url}`);
        continue;
      }

      // 女優名だけの行：女優として登録する（どのお店かは確定しないので在籍は作らない）
      for (const a of page.actressOnly) {
        await ensureActress(index, a.actressName, a.kana, a.aliases, result);
      }

      for (const r of page.rows as ShopGirlRow[]) {
        const actressId = await ensureActress(index, r.actressName, r.kana, r.aliases, result);
        // 行の括弧に書かれたお店を使う（1つのページに複数のお店の表が載っているため）
        const shopName = r.shopNameInRow || page.shopName;
        // 支店名に地域が入っている場合（「◯◯ 難波店」「◯◯福岡店」など）は、
        // ページの地域ではなく支店名の地域を使う。そうしないと大阪の支店を東京として載せてしまう。
        // 店名の途中の地域名（「東京からやってくる店!! 浜松◯◯」など宣伝の言葉）は使わない
        const branch = branchAreaInName(shopName);
        const byName = branch ? prefCodeOfArea(branch) : null;
        const area = byName && byName !== prefCode ? branch : page.area;
        const shop = await ensureShop({ name: shopName, prefCode: byName ?? prefCode, area, genre: page.genre, officialUrl: "" });
        if (shop.created) result.createdShops++;

        await db
          .insert(enrollments)
          .values({
            actressId,
            shopId: shop.id,
            shopDisplayName: r.displayName,
            sourceUrl: url,
            sourceNote: "許可済みまとめサイトのお店のページ（源氏名と女優名の対応）",
            verifiedAt: today,
          })
          // すでに在籍がある場合は源氏名を補う。運営者が「退店」にしたものは戻さない
          .onConflictDoUpdate({
            target: [enrollments.actressId, enrollments.shopId],
            set: { shopDisplayName: r.displayName, sourceUrl: url, verifiedAt: today, updatedAt: new Date() },
          });
        result.appliedEnrollments++;
      }
    } catch (e) {
      result.errors.push(`${url}：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

export { SHOP_DIR_AREA };
