// 取り込みで店舗を用意する共通処理。表記ゆれ（空白・全半角・記号）を吸収して重複を作らない
//   照合キーは保存時に shops.match_key へ書き込み、検索もその列だけで行う。
//   （データベースの関数で全角の正規化まで再現するのは難しいため、プログラム側で作った値を保存する）
import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shops } from "@/db/schema";
import { shopKey } from "../shop-key";

export type ShopSeed = { name: string; prefCode: number; area?: string; genre?: string; officialUrl?: string };

/** 同じ都道府県に、表記ゆれを無視して同じ名前の店があればそれを使う。無ければ作る */
export async function ensureShop(seed: ShopSeed): Promise<{ id: number; created: boolean }> {
  const key = shopKey(seed.name);
  if (!key) throw new Error("店名が空です");

  const [found] = await db
    .select({ id: shops.id })
    .from(shops)
    .where(and(eq(shops.prefCode, seed.prefCode), eq(shops.matchKey, key)))
    .limit(1);
  if (found) return { id: found.id, created: false };

  const [row] = await db
    .insert(shops)
    .values({
      name: seed.name,
      matchKey: key,
      prefCode: seed.prefCode,
      area: seed.area ?? "",
      genre: seed.genre ?? "",
      officialUrl: seed.officialUrl ?? "",
    })
    // 同時に取り込みが走って重複しかけた場合は、既にある方を使う
    .onConflictDoNothing({ target: [shops.prefCode, shops.matchKey] })
    .returning({ id: shops.id });
  if (row) return { id: row.id, created: true };

  const [existing] = await db
    .select({ id: shops.id })
    .from(shops)
    .where(and(eq(shops.prefCode, seed.prefCode), eq(shops.matchKey, key)))
    .limit(1);
  if (!existing) throw new Error(`店舗を用意できませんでした：${seed.name}`);
  return { id: existing.id, created: false };
}
