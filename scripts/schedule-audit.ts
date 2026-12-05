// 出勤データのおかしい箇所を数える（データベースには書き込まない）。
//   bun --env-file=.env.local --conditions=react-server scripts/schedule-audit.ts
//
// お客様から「出勤が間違いまくっている」とのご指摘があったため、
// 「どういう種類の間違いが何件あるか」を先に数で出す。直す前の物差しにする。
import { sql } from "drizzle-orm";
import { db } from "../src/db";
import { todayJst } from "../src/lib/dates";

const today = todayJst();
const one = async (label: string, q: ReturnType<typeof sql>) => {
  const r = (await db.execute<{ n: number }>(q)) as unknown as Array<{ n: number }>;
  console.log(`[audit] ${label}: ${r[0]?.n ?? 0}`);
  return r[0]?.n ?? 0;
};

console.log(`[audit] === 出勤データの点検（本日 ${today}）===`);

await one("本日の出勤の行数", sql`select count(*)::int n from schedules where work_date = ${today} and status='working'`);
await one(
  "　うち 時刻が未設定",
  sql`select count(*)::int n from schedules where work_date=${today} and status='working' and (start_time is null or end_time is null)`,
);
await one(
  "　うち 開始=終了（00:00〜00:00 など、実質ふめい）",
  sql`select count(*)::int n from schedules where work_date=${today} and status='working' and start_time = end_time`,
);
await one(
  "　うち 17時間以上（お店の営業時間を入れてしまった疑い）",
  sql`select count(*)::int n from schedules where work_date=${today} and status='working'
      and start_time is not null and end_time is not null
      and (case when end_time >= start_time then end_time - start_time else end_time - start_time + interval '24 hours' end) >= interval '17 hours'`,
);
await one(
  "　うち 同じ女優が同じ日に2店以上",
  sql`select count(*)::int n from (
        select e.actress_id from schedules s join enrollments e on e.id=s.enrollment_id
        where s.work_date=${today} and s.status='working'
        group by e.actress_id having count(distinct e.shop_id) > 1) t`,
);
await one(
  "　うち 取り込み元が本日確認していない在籍（古い情報の可能性）",
  sql`select count(*)::int n from schedules s join enrollments e on e.id=s.enrollment_id
      where s.work_date=${today} and s.status='working' and (e.verified_at is null or e.verified_at < ${today})`,
);

console.log("[audit] --- 出どころ別（本日・出勤）---");
const byOrigin = (await db.execute<{ origin: string; n: number }>(sql`
  select s.origin::text origin, count(*)::int n from schedules s
  where s.work_date=${today} and s.status='working' group by 1 order by 2 desc`)) as unknown as Array<{ origin: string; n: number }>;
for (const r of byOrigin) console.log(`[audit] 　${r.origin}: ${r.n}`);

console.log("[audit] --- 日付の広がり ---");
const span = (await db.execute<{ 最古: string; 最新: string; 未来: number; 総数: number }>(sql`
  select min(work_date)::text as "最古", max(work_date)::text as "最新",
         count(*) filter (where work_date > ${today})::int as "未来", count(*)::int as "総数"
  from schedules where status='working'`)) as unknown as Array<Record<string, unknown>>;
console.log(`[audit] 　${JSON.stringify(span[0])}`);

console.log("[audit] --- 本日の出勤の時間帯 上位10（同じ時刻に偏っていないか）---");
const times = (await db.execute<{ t: string; n: number }>(sql`
  select coalesce(to_char(start_time,'HH24:MI'),'未設定')||'〜'||coalesce(to_char(end_time,'HH24:MI'),'未設定') t, count(*)::int n
  from schedules where work_date=${today} and status='working' group by 1 order by 2 desc limit 10`)) as unknown as Array<{ t: string; n: number }>;
for (const r of times) console.log(`[audit] 　${r.t}: ${r.n}件`);

console.log("[audit] --- 取り込み元の状態（最後の実行と結果）---");
const sources = (await db.execute<{ kind: string; name: string; last: string | null; status: string }>(sql`
  select kind::text as kind, name, to_char(last_run_at,'MM-DD HH24:MI') as last, left(coalesce(last_status,'(未実行)'),70) as status
  from data_sources where enabled order by kind, id`)) as unknown as Array<Record<string, string | null>>;
for (const s of sources) console.log(`[audit] 　${s.kind} / ${s.name} / 最終 ${s.last ?? "なし"} / ${s.status}`);
if (sources.length === 0) console.log("[audit] 　有効な取り込み元がありません");

console.log("[audit] --- 確認待ちの状態 ---");
const cand = (await db.execute<{ status: string; n: number }>(sql`
  select status::text as status, count(*)::int as n from candidate_girls group by 1 order by 2 desc`)) as unknown as Array<{ status: string; n: number }>;
for (const c of cand) console.log(`[audit] 　${c.status}: ${c.n}`);
if (cand.length === 0) console.log("[audit] 　確認待ちが1件もありません（シティヘブンの取り込みが動いていない可能性）");

console.log("[audit] --- 時刻が怪しい在籍の例（最大10件）---");
const ex = (await db.execute<{ 女優: string; 店: string; 時間: string; 出どころ: string }>(sql`
  select a.name as "女優", sh.name as "店",
         coalesce(to_char(s.start_time,'HH24:MI'),'未設定')||'〜'||coalesce(to_char(s.end_time,'HH24:MI'),'未設定') as "時間",
         s.origin::text as "出どころ"
  from schedules s join enrollments e on e.id=s.enrollment_id
  join actresses a on a.id=e.actress_id join shops sh on sh.id=e.shop_id
  where s.work_date=${today} and s.status='working'
    and (s.start_time = s.end_time or s.start_time is null
      or (case when s.end_time >= s.start_time then s.end_time - s.start_time else s.end_time - s.start_time + interval '24 hours' end) >= interval '17 hours')
  limit 10`)) as unknown as Array<Record<string, string>>;
for (const r of ex) console.log(`[audit] 　${r.女優} / ${r.店} / ${r.時間} / ${r.出どころ}`);

process.exit(0);
