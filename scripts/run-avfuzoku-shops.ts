// お店のページを巡回して「源氏名＝女優名」の対応を取り込む
//   bun scripts/run-avfuzoku-shops.ts            … 全ページ
//   bun scripts/run-avfuzoku-shops.ts 5          … 先頭5ページだけ
//   bun scripts/run-avfuzoku-shops.ts 5 dry      … 読むだけ（書き込まない）
import { runAvfuzokuShops } from "../src/lib/ingest/avfuzoku-shop-run";

const limit = process.argv[2] ? Number(process.argv[2]) : undefined;
const dry = process.argv[3] === "dry";
const r = await runAvfuzokuShops({ limit, dry });
console.log(`お店のページ ${r.pages}件／読めた ${r.pagesRead}件`);
console.log(`源氏名の対応 ${r.rows}件（うち女優名と違うもの ${r.renamed}件）／女優名だけの行 ${r.actressOnly}件／読めず ${r.skipped}件`);
if (!dry) console.log(`在籍の反映 ${r.appliedEnrollments}件／女優を新規追加 ${r.createdActresses}人／お店を新規追加 ${r.createdShops}件／別名を補った ${r.aliasesFilled}件`);
if (r.errors.length) {
  console.log(`\nうまくいかなかったもの ${r.errors.length}件:`);
  for (const e of r.errors.slice(0, 10)) console.log("  ", e);
}
