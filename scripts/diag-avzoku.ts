// avzoku の一覧ページから、何人分・何日分の出勤が読めるかを測る
//   bun scripts/diag-avzoku.ts /tmp/az1.html
import { readFileSync } from "node:fs";
import { parseAvzokuList } from "../src/lib/ingest/avzoku";

const list = parseAvzokuList(readFileSync(process.argv[2], "utf8"));
console.log(`一覧から読めた女優ページ: ${list.actressUrls.length}件`);
console.log(`次のページ: ${list.nextUrl ?? "なし"}`);
for (const u of list.actressUrls.slice(0, 5)) console.log("  ", u);

// 女優ページも調べる: bun scripts/diag-avzoku.ts /tmp/az1.html /tmp/azg.html https://avzoku.com/nekomiya-mike/
if (process.argv[3]) {
  const { parseAvzokuActress } = await import("../src/lib/ingest/avzoku");
  const { todayJst } = await import("../src/lib/dates");
  const a = parseAvzokuActress(readFileSync(process.argv[3], "utf8"), process.argv[4] ?? "", todayJst());
  if (!a) console.log("女優ページを読めませんでした");
  else {
    console.log(`\n女優「${a.name}」`);
    console.log(`お店: 「${a.shopName}」${a.shopUrl}`);
    console.log(`都道府県コード ${a.prefCode}／エリア「${a.area}」業種「${a.genre}」源氏名「${a.displayName}」在籍確認 ${a.verifiedAt}`);
    console.log(`出勤: ${a.schedules?.length ?? 0}件`, JSON.stringify(a.schedules ?? []).slice(0, 400));
  }
}
