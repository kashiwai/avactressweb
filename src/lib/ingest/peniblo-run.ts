// peniblo.site（提携先）からの取り込み。女優名で特定済みのため、確認待ちへは回さない
import "server-only";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { actresses, enrollments, schedules, shops, type DataSource } from "@/db/schema";
import { addDays, todayJst } from "../dates";
import { PENIBLO_SCHEDULE_URL, parsePenibloSchedule, type PenibloEntry } from "./peniblo";
import { normalizeName } from "./name-match";
import { USER_AGENT, checkRobots } from "./robots";
import { ensureShop as ensureShopCommon } from "./ensure-shop";

export type PenibloResult = {
  fetched: number;
  skipped: number;
  applied: number;
  createdActresses: number;
  createdShops: number;
  imagesFilled: number;
  errors: string[];
};

/** 提携先の画像を女優ページで使ってよいか（提携の取り決めに合わせて切り替える） */
export const USE_PARTNER_IMAGES = process.env.PENIBLO_USE_IMAGES === "true";

async function getHtml(url: string): Promise<string> {
  const robots = await checkRobots(url);
  if (!robots.allowed) throw new Error(`${robots.reason}（${url}）`);
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`取得に失敗しました（HTTP ${res.status}：${url}）`);
  return res.text();
}

/** 女優を用意する。同じ名前（表記ゆれを吸収）があれば使い回す */
async function ensureActress(e: PenibloEntry): Promise<{ id: number; created: boolean; imageFilled: boolean }> {
  const key = normalizeName(e.actressName);
  const found = (await db.select({ id: actresses.id, name: actresses.name, imageUrl: actresses.imageUrl }).from(actresses)).find(
    (a) => normalizeName(a.name) === key,
  );
  if (found) {
    // 画像が未登録で、提携先の画像を使ってよい場合だけ補う
    if (USE_PARTNER_IMAGES && !found.imageUrl && e.imageUrl) {
      await db.update(actresses).set({ imageUrl: e.imageUrl, updatedAt: new Date() }).where(eq(actresses.id, found.id));
      return { id: found.id, created: false, imageFilled: true };
    }
    return { id: found.id, created: false, imageFilled: false };
  }
  const [row] = await db
    .insert(actresses)
    .values({ name: e.actressName, imageUrl: USE_PARTNER_IMAGES ? e.imageUrl : "" })
    .returning({ id: actresses.id });
  return { id: row.id, created: true, imageFilled: USE_PARTNER_IMAGES && Boolean(e.imageUrl) };
}

async function ensureShop(e: PenibloEntry, prefCode: number): Promise<{ id: number; created: boolean }> {
  return ensureShopCommon({ name: e.shopName, prefCode, area: e.area, genre: e.genre });
}

export async function runPeniblo(source: DataSource): Promise<PenibloResult> {
  const today = todayJst();
  const result: PenibloResult = {
    fetched: 0,
    skipped: 0,
    applied: 0,
    createdActresses: 0,
    createdShops: 0,
    imagesFilled: 0,
    errors: [],
  };

  const url = source.url || PENIBLO_SCHEDULE_URL;
  const parsed = parsePenibloSchedule(await getHtml(url));
  result.fetched = parsed.entries.length;
  result.skipped = parsed.skipped;
  if (parsed.entries.length === 0) throw new Error("出勤情報を1件も読み取れませんでした。掲載元のページの作りが変わった可能性があります");

  // 取り込んだ在籍（提携先由来）を控えておき、掲載が消えた分の予定を後で下げる
  const touched = new Set<number>();

  for (const e of parsed.entries) {
    if (!e.prefCode) {
      result.skipped++;
      continue;
    }
    try {
      const a = await ensureActress(e);
      if (a.created) result.createdActresses++;
      if (a.imageFilled) result.imagesFilled++;

      const shop = await ensureShop(e, e.prefCode);
      if (shop.created) result.createdShops++;

      const [enr] = await db
        .insert(enrollments)
        .values({
          actressId: a.id,
          shopId: shop.id,
          shopDisplayName: e.actressName,
          sourceUrl: e.sourceUrl,
          sourceNote: "提携先（PeniBlo）の在籍・出勤情報",
          verifiedAt: today,
        })
        .onConflictDoUpdate({
          target: [enrollments.actressId, enrollments.shopId],
          // 運営者が手で「退店」にしたものは戻さない
          set: { sourceUrl: e.sourceUrl, verifiedAt: today, updatedAt: new Date() },
        })
        .returning({ id: enrollments.id, status: enrollments.status });
      if (enr.status !== "active") continue;
      touched.add(enr.id);

      const workDate = addDays(today, e.dayOffset);
      await db
        .insert(schedules)
        .values({
          enrollmentId: enr.id,
          workDate,
          status: "working",
          startTime: e.startTime,
          endTime: e.endTime,
          origin: "ingest",
        })
        .onConflictDoUpdate({
          target: [schedules.enrollmentId, schedules.workDate],
          set: { status: "working", startTime: e.startTime, endTime: e.endTime, origin: "ingest", updatedAt: new Date() },
          // 運営者・お店が手で入れた予定は上書きしない
          setWhere: eq(schedules.origin, "ingest"),
        });
      result.applied++;
    } catch (err) {
      result.errors.push(`${e.actressName}（${e.shopName}）: ${err instanceof Error ? err.message : String(err)}`);
      if (result.errors.length >= 10) return result;
    }
  }

  // 掲載元から消えた3日分の予定を取り下げる（自動取り込みで入れた行のみ）
  if (touched.size > 0) {
    const dates = [0, 1, 2].map((d) => addDays(today, d));
    const stale = await db
      .select({ id: schedules.id })
      .from(schedules)
      .innerJoin(enrollments, eq(enrollments.id, schedules.enrollmentId))
      .where(
        and(
          eq(schedules.origin, "ingest"),
          inArray(schedules.workDate, dates),
          or(isNull(enrollments.sourceUrl), eq(enrollments.sourceNote, "提携先（PeniBlo）の在籍・出勤情報")),
        ),
      );
    const gone = stale.map((s) => s.id);
    if (gone.length > 0) {
      const keep = await db
        .select({ id: schedules.id })
        .from(schedules)
        .where(and(inArray(schedules.enrollmentId, [...touched]), inArray(schedules.workDate, dates)));
      const keepIds = new Set(keep.map((k) => k.id));
      const remove = gone.filter((id) => !keepIds.has(id));
      if (remove.length > 0) await db.delete(schedules).where(inArray(schedules.id, remove));
    }
  }

  return result;
}
