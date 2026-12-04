// 取り込みの口（Vercel Cron などから Authorization: Bearer <CRON_SECRET> 付きで呼ぶ）
// 10分ごとに呼ばれ、1回あたり約4分の締め切りの中で「一覧の取得」と「待ち行列の続き」を処理する
import { timingSafeEqual } from "node:crypto";
import { and, eq, gte } from "drizzle-orm";
import { db } from "@/db";
import { dataSources, ingestRuns } from "@/db/schema";
import { todayJst } from "@/lib/dates";
import { acquireLease, closeAbandonedRuns, drainQueue, enqueueDueSources, isQueuedKind, pruneQueue, releaseLease } from "@/lib/ingest/queue";
import { runSource } from "@/lib/ingest/run";
import { fillDmmPhotos, fillDugaGenres, fillDugaPhotos } from "@/lib/dmm-fill";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 1回の実行で使う時間（上限 300 秒に対して余裕を持たせる） */
const BUDGET_MS = 230_000;
/** 時間を自分で見ない取り込み元を始めるのに必要な残り時間（これを下回ったら次の実行にまわす） */
const OTHERS_MIN_MS = 30_000;
/** 待ち行列が長くても、写真（DMM・DUGA）の補完に使う時間を必ず残す */
const PHOTO_RESERVE_MS = 75_000;
const DMM_FILL_MS = 40_000;
const DUGA_FILL_MS = 20_000;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });

  // 取り込み元を1つだけ実行する（運用で特定の取り込み元を試すとき・1日1回の制限を受けない）
  const only = Number(new URL(req.url).searchParams.get("source"));
  if (Number.isInteger(only) && only > 0) {
    const [s] = await db.select().from(dataSources).where(eq(dataSources.id, only)).limit(1);
    if (!s) return Response.json({ error: "取り込み元が見つかりません" }, { status: 404 });
    if (!(await acquireLease(`ingest:source:${s.id}`, 310_000))) return Response.json({ ok: true, skipped: "この取り込み元はまだ実行中です" });
    try {
      return Response.json({ ok: true, result: await runSource(s) });
    } finally {
      await releaseLease(`ingest:source:${s.id}`);
    }
  }

  // 前の実行がまだ動いていれば、重ねて走らせない（札の期限は上限の300秒より少し長くする）
  if (!(await acquireLease("ingest", 310_000))) return Response.json({ ok: true, skipped: "前の取り込みがまだ実行中です" });
  try {
    return await run();
  } finally {
    await releaseLease("ingest");
  }
}

async function run() {
  const deadline = Date.now() + BUDGET_MS;
  await pruneQueue();
  const abandoned = await closeAbandonedRuns();

  // 待ち行列を使わない種類（JSONフィード等）は、従来どおり1日1回まとめて実行する
  const today = todayJst();
  const others = (await db.select().from(dataSources).where(and(eq(dataSources.enabled, true), eq(dataSources.termsConfirmed, true)))).filter(
    (s) => !isQueuedKind(s.kind),
  );
  let othersRun = 0;
  const othersCutOff: string[] = [];
  for (const s of others) {
    // 残り時間が少ないときは次の実行にまわす（始めてしまうと途中で強制終了されるため）
    if (deadline - Date.now() < OTHERS_MIN_MS) break;
    const [already] = await db
      .select({ id: ingestRuns.id })
      .from(ingestRuns)
      .where(and(eq(ingestRuns.sourceId, s.id), gte(ingestRuns.startedAt, new Date(`${today}T00:00:00+09:00`))))
      .limit(1);
    if (already) continue;
    // cityheaven・peniblo などは自分では時間を見ないため、ここで必ず打ち切る。
    // 打ち切らないと処理全体が上限の300秒で強制終了され、毎回エラーになる。
    // 残りは毎日の更新（GitHub Actions、時間の上限が長い）が最後まで処理する
    const cut = await Promise.race([
      runSource(s).then(() => false as const),
      new Promise<true>((r) => setTimeout(() => r(true), Math.max(0, deadline - Date.now()))),
    ]);
    if (cut) {
      othersCutOff.push(`#${s.id} ${s.kind} ${s.name}`);
      console.error(`[ingest] 時間切れで打ち切りました: #${s.id} ${s.kind} ${s.name}`);
      break;
    }
    othersRun++;
  }

  const enqueued = await enqueueDueSources(deadline);
  const drainDeadline = deadline - PHOTO_RESERVE_MS;
  const drained = await drainQueue(drainDeadline);
  // 取り込みで時間が余ったら、DMM の公式画像で女優の写真を補う（APIキーが未設定なら何もしない）
  // 待ち行列が長い日でも写真の補完が止まらないよう、写真用の時間を先に確保しておく
  const photoStart = Math.max(Date.now(), drainDeadline);
  const photos = await fillDmmPhotos(photoStart + DMM_FILL_MS);
  const duga = await fillDugaPhotos(photoStart + DMM_FILL_MS + DUGA_FILL_MS);
  const genres = await fillDugaGenres(deadline);
  return Response.json({ ok: true, abandoned, othersRun, othersCutOff, enqueued, ...drained, photos, duga, genres });
}
