// 確認待ちの突き合わせを実行する口
//   ?dry=1          … 結果を見るだけ（変更しない）
//   指定なし        … 上位2段階だけ自動で結び付ける
//   ?levels=all     … 「他店で同じ源氏名・候補1人」も含める（取り違えの危険が少し上がる）
import { timingSafeEqual } from "node:crypto";
import { applyMatches, matchCandidates, writeAmbiguousNotes, type MatchLevel } from "@/lib/ingest/candidate-match";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const levels: MatchLevel[] =
    url.searchParams.get("levels") === "all"
      ? ["same_shop_same_name", "name_is_actress", "unique_display_name"]
      : ["same_shop_same_name", "name_is_actress"];

  const report = await matchCandidates(levels);
  const byLevel = report.matched.reduce<Record<string, number>>((acc, m) => {
    acc[m.level] = (acc[m.level] ?? 0) + 1;
    return acc;
  }, {});

  if (dry) {
    return Response.json({
      ok: true,
      dry: true,
      matched: report.matched.length,
      byLevel,
      ambiguous: report.ambiguous.length,
      unmatched: report.unmatched,
      examples: report.matched.slice(0, 10).map((m) => `${m.displayName}（${m.shopName}）→ ${m.actressName}`),
    });
  }

  const applied = await applyMatches(report.matched, null);
  const noted = await writeAmbiguousNotes(report);
  return Response.json({ ok: true, applied, byLevel, ambiguousNoted: noted, unmatched: report.unmatched });
}
