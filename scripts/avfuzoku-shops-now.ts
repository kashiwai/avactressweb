// 許可済みまとめサイトのお店のページから「源氏名＝女優名」の対応を取り込む。
// 虎の穴のように、女優がAV名ではなく「最高傑作単体」のような源氏名で載っている店に効く。
//   bun --env-file=.env.local --conditions=react-server scripts/avfuzoku-shops-now.ts --apply
//   ... （--apply を付けないと読み取るだけでデータベースへ書かない）
//   ... --limit=10 --offset=0   ページ数を区切る（試すとき）
//
// 毎日の更新（.github/workflows/daily-shifts.yml）から呼ばれる。
import { runAvfuzokuShops } from "../src/lib/ingest/avfuzoku-shop-run";

const apply = process.argv.includes("--apply");
const num = (name: string) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? Number(a.split("=")[1]) || undefined : undefined;
};

const r = await runAvfuzokuShops({ dry: !apply, limit: num("limit"), offset: num("offset") });

console.log(
  [
    apply ? "[avfuzoku-shops] applied" : "[avfuzoku-shops] dry run (no writes)",
    `pages=${r.pages}`,
    `pagesRead=${r.pagesRead}`,
    `rows=${r.rows}`,
    `actressOnly=${r.actressOnly}`,
    `skipped=${r.skipped}`,
    `renamed=${r.renamed}`,
    `appliedEnrollments=${r.appliedEnrollments}`,
    `createdActresses=${r.createdActresses}`,
    `createdShops=${r.createdShops}`,
    `aliasesFilled=${r.aliasesFilled}`,
  ].join(" "),
);
for (const e of r.errors.slice(0, 20)) console.error(`[avfuzoku-shops] ${e}`);
if (r.errors.length > 20) console.error(`[avfuzoku-shops] ほか ${r.errors.length - 20} 件`);
process.exit(0);
