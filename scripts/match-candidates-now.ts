// 確認待ちの源氏名を、在籍データと突き合わせて女優に結び付ける。
//   bun --env-file=.env.local --conditions=react-server scripts/match-candidates-now.ts --apply
//   ... （--apply を付けないと結果を見るだけで何も変えない）
//   ... --levels=all   「他店で同じ源氏名・候補1人」も含める（取り違えの危険が少し上がる）
//
// 毎日の更新（.github/workflows/daily-shifts.yml）から呼ばれる。
import { applyMatches, matchCandidates, writeAmbiguousNotes, type MatchLevel } from "../src/lib/ingest/candidate-match";

const apply = process.argv.includes("--apply");
const levels: MatchLevel[] = process.argv.includes("--levels=all")
  ? ["same_shop_same_name", "name_is_actress", "unique_display_name"]
  : ["same_shop_same_name", "name_is_actress"];

const report = await matchCandidates(levels);
const byLevel = report.matched.reduce<Record<string, number>>((acc, m) => {
  acc[m.level] = (acc[m.level] ?? 0) + 1;
  return acc;
}, {});

if (!apply) {
  console.log(
    `[match-candidates] dry run (no changes) matched=${report.matched.length} ambiguous=${report.ambiguous.length} unmatched=${report.unmatched} byLevel=${JSON.stringify(byLevel)}`,
  );
  for (const m of report.matched.slice(0, 10)) console.log(`[match-candidates] 例: ${m.displayName}（${m.shopName}）→ ${m.actressName}`);
  process.exit(0);
}

const applied = await applyMatches(report.matched, null);
const noted = await writeAmbiguousNotes(report);
console.log(
  `[match-candidates] applied=${applied} ambiguousNoted=${noted} unmatched=${report.unmatched} byLevel=${JSON.stringify(byLevel)}`,
);
process.exit(0);
