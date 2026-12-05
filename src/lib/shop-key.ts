// 店名の照合キー。表記ゆれ（空白・全半角・記号・カタカナと英字）を吸収して、同じ店を1つにまとめる
//   「CLUB虎の穴 難波店」「CLUB 虎の穴難波店」「ＣＬＵＢ虎の穴難波店」「クラブ虎の穴難波店」
//   → すべて同じ店
//   「ミセス虎の穴」「Mrs.虎の穴」「ミセス虎の穴～色情と愛欲にまみれる淑女の集い～」
//   → すべて同じ店

/**
 * お店の名前によく使われる言葉のうち、カタカナと英字の両方で書かれるもの。
 * どちらで書かれていても同じ店と見なせるよう、英字の側へそろえる。
 *
 * 短い言葉（ザ・ミス など）は、別の言葉の一部を壊すおそれがあるため入れない。
 * 例: 「ミス」を miss にすると「ミスティ」が misstい になってしまう。
 */
const KANA_TO_LATIN: ReadonlyArray<readonly [RegExp, string]> = [
  [/クラブ/g, "club"],
  [/ミセス/g, "mrs"],
  [/ニューハーフ/g, "newhalf"], // 「ニュー」より先に置く（長い方から当てる）
  [/ニュー/g, "new"],
  [/グループ/g, "group"],
  [/ソープランド/g, "soapland"],
  [/デリヘル/g, "deriheru"],
  [/ヘルス/g, "health"],
  [/エステ/g, "este"],
  [/ホテル/g, "hotel"],
  [/サロン/g, "salon"],
  [/スパ/g, "spa"],
];

/** 英字で書かれた側も同じ形にそろえる（Mrs. → mrs など。NFKC と小文字化の後に当てる） */
const LATIN_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmrs\b/g, "mrs"],
  [/\bmr\b/g, "mr"],
];

/**
 * 店名から照合用のキーを作る。
 *
 * 1. 全角英数・全角記号を半角へ
 * 2. 飾りの副題（～…～ や 【…】 の中身）を外す
 *    「ミセス虎の穴～色情と愛欲にまみれる淑女の集い～」→「ミセス虎の穴」
 * 3. カタカナと英字で書かれる言葉を英字へそろえる（クラブ→club）
 * 4. 空白と区切り記号を除き、英字は小文字にそろえる
 *
 * 長音「ー」は語の一部なので残す（ゴールド→ゴルドになるのを防ぐ）。
 */
export function shopKey(name: string): string {
  let s = name.normalize("NFKC");

  // 飾りの副題を外す。店名の後ろに付く「～…～」「【…】」「〜…〜」が対象。
  // 名前の本体が消えないよう、前に2文字以上残る場合だけ外す
  s = s.replace(/(.{2,}?)\s*[~〜～][^~〜～]{2,}[~〜～]\s*$/, "$1");
  s = s.replace(/(.{2,}?)\s*[【［\[][^】］\]]{2,}[】］\]]\s*$/, "$1");

  s = s.toLowerCase();
  for (const [re, to] of LATIN_ALIASES) s = s.replace(re, to);
  for (const [re, to] of KANA_TO_LATIN) s = s.replace(re, to);

  s = s
    .replace(/[\s　]/g, "") // 半角・全角の空白を除く
    // 区切り・接続に使われる記号を除く。長音「ー」は語の一部なので残す
    .replace(/[-－―‐~〜～・.,、。'"&＆]/g, "");

  // 末尾の「店」は付けても付けなくても同じ店を指す。
  //   「CLUB虎の穴×風神会館 大阪」=「CLUB虎の穴×風神会館 大阪店」
  // 名前の本体が消えないよう、前に2文字以上残る場合だけ外す
  return s.replace(/^(.{2,})店$/, "$1");
}

/** 2つの店名が同じ店を指すか */
export function sameShop(a: string, b: string): boolean {
  return shopKey(a) === shopKey(b);
}
