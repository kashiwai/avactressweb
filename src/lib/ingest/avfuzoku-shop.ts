// avfuzoku-soap-deli.com の「お店ごとのページ」の読み取り（運営者の許可を得た取り込み元）。通信は行わない純粋関数のみ
//
// このサイトのお店のページには、このサイトの一番大事な情報が載っている:
//   源氏名(お店での名前)  =  AV女優名
// 例: 「最高傑作単体(CLUB 虎の穴)=藤森里穂(ふじもりりほ)」
// お店の掲載では「最高傑作単体」としか出ていないため、この対応表が無いと誰なのか分からない。
import { shopKey } from "../shop-key";
import { prefCodeOfArea } from "./avfuzoku";

/** お店のページが置かれている地域のフォルダ名 → 地域名（都道府県を割り出すのに使う） */
export const SHOP_DIR_AREA: Record<string, string> = {
  "yoshiwara-nsnn": "吉原",
  "kawasaki-nsnn": "川崎",
  "fukuhara-nsnn": "福原",
  "yokohama-nsnn": "横浜",
  susukino: "すすきの",
  hakata: "博多",
  shinzyuku: "新宿",
  roppongi: "六本木",
  kanaduen: "金津園",
};

/**
 * 全記事リスト（sitemap.html）から、お店のページのURLを集める。
 * 同じ地域のフォルダには体験談や講座の記事も混ざっているため、
 * リンクの文に「在籍」と書かれているもの（＝在籍している女優を載せたページ）だけを選ぶ。
 * all を渡すと、選ばずに地域フォルダの全ページを返す（取りこぼしを調べるときに使う）。
 */
export function parseShopPageIndex(html: string, opts: { all?: boolean } = {}): string[] {
  const urls = new Set<string>();
  const re =
    /<a[^>]*href="(?:\.\/|\/|https:\/\/www\.avfuzoku-soap-deli\.com\/)([a-z-]+)\/([a-z0-9_-]+\.html)"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (!SHOP_DIR_AREA[m[1]]) continue;
    if (m[2] === "index.html") continue;
    if (!opts.all && !/在籍/.test(strip(m[3]))) continue;
    urls.add(`https://www.avfuzoku-soap-deli.com/${m[1]}/${m[2]}`);
  }
  return [...urls];
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const strip = (html: string) => decode(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** 読みがな（ひらがな・カタカナ・長音だけ）かどうか。括弧の中が「読み」か「別名」かを見分ける */
function isKana(s: string): boolean {
  return s.length > 0 && /^[ぁ-んァ-ヶー・\s]+$/.test(s);
}

/** 取り込んではいけない文字列（作品番号・案内文など、人の名前ではないもの） */
function isNotAName(s: string): boolean {
  if (!s) return true;
  if (s.length > 20) return true;
  if (/^(FC2|fc2)[-_]/.test(s)) return true;
  if (/^\d+$/.test(s)) return true;
  if (/(動画|作品|こちら|ページ|公式|サイト|詳細|一覧|ランキング|クーポン|割引)/.test(s)) return true;
  return false;
}

/**
 * 「女優名(よみ)、別名、別名」の形を分ける。
 * 括弧の中はひらがな・カタカナだけなら読み、そうでなければ別の芸名として扱う
 */
export function parseActressSide(s: string): { actressName: string; kana: string; aliases: string[] } | null {
  const parts = s
    .split(/[、,]/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const first = parts[0].match(/^(.+?)\s*[（(]([^（()）]*)[)）]\s*$/);
  const actressName = (first ? first[1] : parts[0]).trim();
  if (isNotAName(actressName)) return null;
  const inParen = (first?.[2] ?? "").trim();
  const kana = isKana(inParen) ? inParen : "";
  const aliases = [...(inParen && !kana ? [inParen] : []), ...parts.slice(1)]
    .map((x) => x.replace(/\s*[（(][^（()）]*[)）]\s*$/, "").trim())
    .filter((x) => x && !isNotAName(x) && x !== actressName);
  return { actressName, kana, aliases };
}

export type ShopGirlRow = {
  /** お店での名前（源氏名）。これがお店の掲載に出ている名前 */
  displayName: string;
  /** AV女優名（主たるもの） */
  actressName: string;
  /** 読みがな（分かる場合） */
  kana: string;
  /** 同じ人の別の芸名 */
  aliases: string[];
  /** 行に書かれていたお店の名前（括弧の中） */
  shopNameInRow: string;
  /** 女優ページへのリンク（根拠として残す） */
  actressUrl: string;
};

export type ShopPage = {
  /** ページの表題から読んだお店の名前 */
  shopName: string;
  /** 業種 */
  genre: string;
  /** 地域名 */
  area: string;
  prefCode: number | null;
  rows: ShopGirlRow[];
  /**
   * 女優名だけが書かれていた行（源氏名の記載が無い＝お店での名前も女優名のまま）。
   * どのお店の行なのかが確定しないため、在籍は作らず、女優名と読み・別名だけを使う
   */
  actressOnly: Array<{ actressName: string; kana: string; aliases: string[]; actressUrl: string }>;
  /** 読めなかった行の数（取りこぼしを隠さないために数える） */
  skipped: number;
  /** 源氏名の対応ではない案内リンク（「◯◯の風俗在籍情報」など）の数。取りこぼしではない */
  related: number;
};

/** ページの表題から店名と業種を読む。例「CLUB虎の穴(デリヘル)に在籍しているAV女優の風俗嬢【最新2026年版】」 */
export function parseShopTitle(title: string): { shopName: string; genre: string } {
  const t = decode(title).replace(/\s+/g, " ").trim();
  const head = t.replace(/に在籍している.*$/, "").replace(/【.*$/, "").trim();
  const m = head.match(/^(.+?)[（(]([^（()）]+)[)）]\s*$/);
  if (m) return { shopName: m[1].trim(), genre: m[2].trim() };
  return { shopName: head, genre: "" };
}

/**
 * お店のページを読んで「源氏名 → 女優名」の対応を取り出す。
 * 行の形: 源氏名(お店の名前)=女優名(よみ) あるいは 女優名(よみ)、別名、別名
 */
export function parseShopPage(html: string, url: string): ShopPage {
  const titleM = html.match(/<title>([\s\S]*?)<\/title>/);
  const { shopName, genre } = parseShopTitle(titleM?.[1] ?? "");
  const dir = url.replace("https://www.avfuzoku-soap-deli.com/", "").split("/")[0];
  const area = SHOP_DIR_AREA[dir] ?? "";
  const prefCode = area ? prefCodeOfArea(area) : null;

  const rows: ShopGirlRow[] = [];
  const actressOnly: ShopPage["actressOnly"] = [];
  const seen = new Set<string>();
  const onlySeen = new Set<string>();
  let skipped = 0;
  let related = 0;

  // 行は <a href="../xx-avzyoyu/name.html">源氏名(店名)=女優名(よみ)</a> の形
  const re = /<a\s+href="([^"]*avzyoyu\/[^"]+\.html)"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const actressUrl = m[1].replace(/^\.\.\//, "https://www.avfuzoku-soap-deli.com/");
    const text = strip(m[2]);
    if (!text) continue;

    const eq = text.indexOf("=");
    if (eq < 0) {
      // 「◯◯の風俗在籍情報」のような案内リンク。源氏名の対応は書かれていないので取りこぼしではない
      if (/在籍情報|について|まとめ/.test(text)) {
        related++;
        continue;
      }
      // 女優名だけの行。どのお店の行かは確定しないので、女優名だけを拾う
      const only = parseActressSide(text);
      if (only && !onlySeen.has(only.actressName)) {
        onlySeen.add(only.actressName);
        actressOnly.push({ ...only, actressUrl });
        continue;
      }
      skipped++;
      continue;
    }
    const left = text.slice(0, eq).trim();
    const right = text.slice(eq + 1).trim();
    if (!left || !right) {
      skipped++;
      continue;
    }

    // 左側「源氏名(お店の名前)」を分ける。お店の名前が無い書き方も許す
    const lm = left.match(/^(.+?)\s*[（(]([^（()）]*)[)）]\s*$/);
    const displayName = (lm ? lm[1] : left).trim();
    const shopNameInRow = (lm?.[2] ?? "").trim();
    if (isNotAName(displayName)) {
      skipped++;
      continue;
    }

    // 右側「女優名(よみ)、別名、別名」を分ける
    const side = parseActressSide(right);
    if (!side) {
      skipped++;
      continue;
    }
    const { actressName, kana, aliases } = side;

    // 1つのページに複数のお店の表が載っていることがある。行の括弧に書かれたお店で分けないと、
    // 同じ源氏名の行が重複と見なされて消えてしまう
    const key = `${shopKey(shopNameInRow || shopName)}|${shopKey(displayName)}|${actressName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ displayName, actressName, kana, aliases, shopNameInRow, actressUrl });
  }

  return { shopName, genre, area, prefCode, rows, actressOnly, skipped, related };
}
