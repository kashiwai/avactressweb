// 確認待ちの女の子（シティヘブン掲載）を、既存のデータと突き合わせて女優を割り出す。
//   すでに分かっている「源氏名 → 女優」の対応を手がかりにする。
//   1人に定まらないものは自動で結び付けず、候補を添えて運営者の確認に残す。
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { actresses, candidateGirls, enrollments, shops } from "@/db/schema";
import { normalizeName } from "./name-match";
import { shopKey } from "../shop-key";

/** 確からしさの段階。上ほど確実 */
export type MatchLevel =
  | "same_shop_same_name" // 同じ店で同じ源氏名の在籍がある（最も確実）
  | "name_is_actress" // 源氏名がそのまま女優名
  | "unique_display_name"; // 別の店だが、その源氏名を使う女優が1人に定まる

export const LEVEL_LABEL: Record<MatchLevel, string> = {
  same_shop_same_name: "同じ店で同じ名前の在籍あり",
  name_is_actress: "源氏名が女優名と一致",
  unique_display_name: "他店で同じ源氏名・候補1人",
};

export type CandidateMatch = {
  candidateId: number;
  displayName: string;
  shopName: string;
  actressId: number;
  actressName: string;
  level: MatchLevel;
};

export type MatchReport = {
  matched: CandidateMatch[];
  /** 候補が複数いて決められなかったもの */
  ambiguous: Array<{ candidateId: number; displayName: string; shopName: string; candidates: Array<{ id: number; name: string }> }>;
  /** 手がかりが無かったもの */
  unmatched: number;
};

/**
 * 確認待ちを突き合わせる。どの段階まで自動で結び付けるかは levels で指定する。
 * 既定は上位2段階のみ（「他店で同じ源氏名」は候補を出すだけで自動では結び付けない）。
 */
export async function matchCandidates(
  levels: MatchLevel[] = ["same_shop_same_name", "name_is_actress"],
): Promise<MatchReport> {
  const pending = await db.select().from(candidateGirls).where(eq(candidateGirls.status, "pending"));
  if (pending.length === 0) return { matched: [], ambiguous: [], unmatched: 0 };

  // 既存の「源氏名 → 女優」の対応をまとめて読み出す
  const enr = await db
    .select({
      actressId: enrollments.actressId,
      actressName: actresses.name,
      displayName: enrollments.shopDisplayName,
      shopId: enrollments.shopId,
      shopMatchKey: shops.matchKey,
      shopPref: shops.prefCode,
    })
    .from(enrollments)
    .innerJoin(actresses, eq(actresses.id, enrollments.actressId))
    .innerJoin(shops, eq(shops.id, enrollments.shopId));

  // 「店 + 源氏名」→ 女優
  const byShopAndName = new Map<string, Set<number>>();
  // 「源氏名」→ 女優（店は問わない）
  const byName = new Map<string, Set<number>>();
  const nameOf = new Map<number, string>();
  for (const e of enr) {
    const dn = normalizeName(e.displayName);
    if (!dn) continue;
    nameOf.set(e.actressId, e.actressName);
    const k1 = `${e.shopPref}|${e.shopMatchKey}|${dn}`;
    byShopAndName.set(k1, (byShopAndName.get(k1) ?? new Set()).add(e.actressId));
    byName.set(dn, (byName.get(dn) ?? new Set()).add(e.actressId));
  }

  // 女優名そのものの索引
  const all = await db.select({ id: actresses.id, name: actresses.name }).from(actresses);
  const byActressName = new Map<string, Set<number>>();
  for (const a of all) {
    const k = normalizeName(a.name);
    if (!k) continue;
    nameOf.set(a.id, a.name);
    byActressName.set(k, (byActressName.get(k) ?? new Set()).add(a.id));
  }

  const report: MatchReport = { matched: [], ambiguous: [], unmatched: 0 };

  for (const c of pending) {
    const dn = normalizeName(c.displayName);
    if (!dn) {
      report.unmatched++;
      continue;
    }
    const shopK = `${c.prefCode}|${shopKey(c.shopName)}|${dn}`;

    const tries: Array<{ level: MatchLevel; set: Set<number> | undefined }> = [
      { level: "same_shop_same_name", set: byShopAndName.get(shopK) },
      { level: "name_is_actress", set: byActressName.get(dn) },
      { level: "unique_display_name", set: byName.get(dn) },
    ];

    let decided = false;
    for (const t of tries) {
      if (!t.set || t.set.size === 0) continue;
      if (t.set.size === 1) {
        const actressId = [...t.set][0];
        if (levels.includes(t.level)) {
          report.matched.push({
            candidateId: c.id,
            displayName: c.displayName,
            shopName: c.shopName,
            actressId,
            actressName: nameOf.get(actressId) ?? "",
            level: t.level,
          });
          decided = true;
        }
        break;
      }
      // 複数候補 → 自動では決めず、候補を添えて残す
      report.ambiguous.push({
        candidateId: c.id,
        displayName: c.displayName,
        shopName: c.shopName,
        candidates: [...t.set].map((id) => ({ id, name: nameOf.get(id) ?? "" })),
      });
      decided = true;
      break;
    }
    if (!decided) report.unmatched++;
  }
  return report;
}

/** 突き合わせの結果を実際に反映する（在籍を作り、確認待ちを「結び付け済み」にする） */
export async function applyMatches(matches: CandidateMatch[], userId: number | null): Promise<number> {
  if (matches.length === 0) return 0;
  const cands = await db
    .select()
    .from(candidateGirls)
    .where(inArray(candidateGirls.id, matches.map((m) => m.candidateId)));
  const byId = new Map(cands.map((c) => [c.id, c]));

  let n = 0;
  for (const m of matches) {
    const c = byId.get(m.candidateId);
    if (!c) continue;
    const key = shopKey(c.shopName);
    let [shop] = await db
      .select({ id: shops.id })
      .from(shops)
      .where(and(eq(shops.prefCode, c.prefCode), eq(shops.matchKey, key)))
      .limit(1);
    if (!shop) {
      [shop] = await db
        .insert(shops)
        .values({ name: c.shopName, matchKey: key, prefCode: c.prefCode, area: c.area, genre: c.genre, officialUrl: c.shopUrl })
        .returning({ id: shops.id });
    }
    await db
      .insert(enrollments)
      .values({
        actressId: m.actressId,
        shopId: shop.id,
        shopDisplayName: c.displayName,
        sourceUrl: c.girlUrl,
        sourceNote: `シティヘブン掲載（${LEVEL_LABEL[m.level]}で突き合わせ）`,
        verifiedAt: new Date().toISOString().slice(0, 10),
      })
      // すでに在籍がある場合は、源氏名と根拠だけ補う（運営者が退店にしたものは戻さない）
      .onConflictDoUpdate({
        target: [enrollments.actressId, enrollments.shopId],
        set: { shopDisplayName: c.displayName, updatedAt: new Date() },
      });
    await db
      .update(candidateGirls)
      .set({ status: "linked", linkedActressId: m.actressId, decidedBy: userId, decidedAt: new Date(), note: LEVEL_LABEL[m.level] })
      .where(eq(candidateGirls.id, m.candidateId));
    n++;
  }
  return n;
}

/** 候補が複数あったものに、候補名をメモとして書き込む（運営者が選びやすくする） */
export async function writeAmbiguousNotes(report: MatchReport): Promise<number> {
  let n = 0;
  for (const a of report.ambiguous) {
    const names = a.candidates.map((c) => c.name).filter(Boolean).slice(0, 5).join("・");
    if (!names) continue;
    await db.update(candidateGirls).set({ note: `候補: ${names}` }).where(eq(candidateGirls.id, a.candidateId));
    n++;
  }
  return n;
}
