// お店の照合キーを埋め、重複をまとめ、一意の制約を付ける口
//   ?dry=1          … 数えるだけ（変更しない）
//   ?groups=200     … 一度にまとめる組数を区切る（1回の実行時間に収めるため）
import { timingSafeEqual } from "node:crypto";
import { syncShopKeys } from "@/lib/ingest/shop-keys";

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
  const limitGroups = Number(url.searchParams.get("groups") ?? "0") || undefined;

  try {
    const r = await syncShopKeys({ dry, limitGroups });
    return Response.json({ ok: true, dry, ...r });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
