// お店の照合キーを埋めて、同じ店の重複を1つにまとめる。
//   bun --env-file=.env.local --conditions=react-server scripts/shop-keys-now.ts --apply
//   ... （--apply を付けないと数えるだけで何も変えない）
//   ... --groups=200   一度にまとめる組数を区切る（時間を区切りたいとき）
//
// 毎日の更新（.github/workflows/daily-shifts.yml）から呼ばれる。
// 何度流しても同じ結果になるため、途中で止まっても翌日に続きが進む。
import { syncShopKeys } from "../src/lib/ingest/shop-keys";

const apply = process.argv.includes("--apply");
const groupsArg = process.argv.find((a) => a.startsWith("--groups="));
const limitGroups = groupsArg ? Number(groupsArg.split("=")[1]) || undefined : undefined;

const r = await syncShopKeys({ dry: !apply, limitGroups });

console.log(
  [
    apply ? "[shop-keys] applied" : "[shop-keys] dry run (no changes)",
    `shops=${r.shops}`,
    `filled=${r.filled}`,
    `duplicateGroups=${r.duplicateGroups}`,
    `mergedShops=${r.mergedShops}`,
    `movedEnrollments=${r.movedEnrollments}`,
    `droppedEnrollments=${r.droppedEnrollments}`,
    `remainingDuplicates=${r.remainingDuplicates}`,
    `uniqueIndexReady=${r.uniqueIndexReady}`,
  ].join(" "),
);
for (const e of r.errors) console.error(`[shop-keys] ${e}`);
process.exit(0);
