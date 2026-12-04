// 店名の照合キー。表記ゆれ（空白・全半角・記号）を吸収して、同じ店を1つにまとめる
//   「CLUB虎の穴 難波店」「CLUB 虎の穴難波店」「ＣＬＵＢ虎の穴難波店」→ すべて同じ店

/**
 * 店名から照合用のキーを作る。
 * 全角英数は半角へ、カタカナはそのまま、空白と一部の記号は取り除き、英字は小文字にそろえる。
 */
export function shopKey(name: string): string {
  return name
    .normalize("NFKC") // 全角英数・全角記号を半角へ
    .replace(/[\s　]/g, "") // 半角・全角の空白を除く
    // 区切り・接続に使われる記号を除く。長音「ー」は語の一部なので残す（ゴールド→ゴルドを防ぐ）
    .replace(/[-－―‐~〜～・.,、。'"&＆]/g, "")
    .toLowerCase();
}

/** 2つの店名が同じ店を指すか */
export function sameShop(a: string, b: string): boolean {
  return shopKey(a) === shopKey(b);
}
