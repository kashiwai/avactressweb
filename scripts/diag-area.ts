import { branchAreaInName, prefCodeOfArea } from "../src/lib/ingest/avfuzoku";
const names = ["CLUB 虎の穴 難波店","CLUB虎の穴 福岡店","ミセス虎の穴","CLUB虎の穴青山店",
  "沼津ハンパじゃない東京","A○女優＆人気フードルが東京からやってくる店!! 浜松ハンパじゃない学園",
  "ニュー東京ソープランド","東京♂風俗の神様 町田・相模原店","BLUE BIRD(ブルーバード町田",
  "ごほうびSPA名古屋店","THE ESUTE HOUSE 名古屋","LIBE札幌すすきの店","舐めたくてグループ～君とヤリスギ学園～町田校",
  "ラブリップ川越店","SARA（サラ） 日本橋","浜松POISON","レゴリス東京"];
for (const n of names) {
  const a = branchAreaInName(n);
  console.log(`${a ? "直す  " : "見送り"} ${n} → 支店地域「${a}」${a ? `都道府県 ${prefCodeOfArea(a)}` : ""}`);
}
