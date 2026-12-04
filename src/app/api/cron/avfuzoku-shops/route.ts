// 許可済みまとめサイトの「お店のページ」から 源氏名＝女優名 の対応を取り込む口
//   ?dry=1              … 読むだけ（書き込まない）
//   ?limit=20&offset=40 … ページの範囲を区切って読む（1回の上限時間に収めるため）
import { timingSafeEqual } from "node:crypto";
import { runAvfuzokuShops } from "@/lib/ingest/avfuzoku-shop-run";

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
  const limit = Number(url.searchParams.get("limit") ?? "0") || undefined;
  const offset = Number(url.searchParams.get("offset") ?? "0") || 0;

  try {
    const r = await runAvfuzokuShops({ limit, offset, dry });
    return Response.json({ ok: true, dry, ...r, errors: r.errors.slice(0, 20) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
