// アフィリエイト連携の充足率を数える（データベースには書き込まない）。
//   bun --env-file=.env.local --conditions=react-server scripts/affiliate-coverage.ts
//
// 女優ページには FANZA の作品枠と DUGA の作品枠があり、それぞれ
// 「女優に作品提供元のIDが結び付いているか」で表示が決まる。
// どこが埋まっていないかを数字で出し、埋める作業の前後で比べられるようにする。
import { sql } from "drizzle-orm";
import { db } from "../src/db";
import { dmmConfigured } from "../src/lib/dmm";
import { dugaConfigured } from "../src/lib/duga";

const rows = (await db.execute<Record<string, number>>(sql`
  select
    count(*)::int                                                              as 女優の総数,
    count(*) filter (where coalesce(duga_performer_id,'') <> '')::int           as duga_id,
    count(*) filter (where coalesce(dmm_actress_id,'')   <> '')::int            as dmm_id,
    count(*) filter (where image_url <> '')::int                                as 公式写真,
    count(*) filter (where image_url = '' and source_image_url <> '')::int      as 取込元写真,
    count(*) filter (where image_url = '' and source_image_url = '')::int       as 写真なし,
    count(*) filter (where duga_checked_at is null)::int                        as duga未照合,
    count(*) filter (where dmm_checked_at  is null)::int                        as dmm未照合
  from actresses
  where is_published and not opted_out
`)) as unknown as Array<Record<string, number>>;

const links = (await db.execute<{ provider: string; n: number }>(sql`
  select provider::text as provider, count(*)::int as n from affiliate_links where enabled group by provider order by 2 desc
`)) as unknown as Array<{ provider: string; n: number }>;

const a = rows[0] ?? {};
const pct = (n: number) => (a.女優の総数 ? `${Math.round((n / a.女優の総数) * 1000) / 10}%` : "-");

console.log("[coverage] === アフィリエイト連携の充足率 ===");
console.log(`[coverage] 女優の総数: ${a.女優の総数}`);
console.log(`[coverage] DUGAのIDあり: ${a.duga_id} (${pct(a.duga_id)})  未照合: ${a.duga未照合}  APIキー: ${dugaConfigured() ? "あり" : "なし"}`);
console.log(`[coverage] FANZAのIDあり: ${a.dmm_id} (${pct(a.dmm_id)})  未照合: ${a.dmm未照合}  APIキー: ${dmmConfigured() ? "あり" : "なし"}`);
console.log(`[coverage] 公式写真: ${a.公式写真} (${pct(a.公式写真)})  取込元の写真: ${a.取込元写真}  写真なし: ${a.写真なし}`);
console.log(`[coverage] リンク: ${links.length ? links.map((l) => `${l.provider}=${l.n}`).join(" ") : "なし"}`);
if (!dmmConfigured()) console.log("[coverage] 注意: FANZA(DMM)のAPIキーが未設定のため、FANZAの作品枠と公式写真は埋まりません（DMM_API_ID と DMM_AFFILIATE_ID が必要）");
process.exit(0);
