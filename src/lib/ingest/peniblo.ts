// peniblo.site（提携先）の出勤一覧の読み取り。通信は行わない純粋関数のみ
//  この取り込み元は「女優名で特定済み」のデータを持つため、源氏名の照合が不要
import { prefCodeOfSlug } from "./cityheaven";
import { normalizeGenre } from "./avzoku";

export const PENIBLO_ORIGIN = "https://peniblo.site";
/** 地域別の全出勤一覧（本日・明日・明後日の3日分） */
export const PENIBLO_SCHEDULE_URL = `${PENIBLO_ORIGIN}/shukkin`;

const decode = (s: string) =>
  s
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const text = (html: string) => decode(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

export type PenibloEntry = {
  /** 女優名（提携先で特定済み） */
  actressName: string;
  /** 提携先の掲載ページ（在籍の根拠として記録する） */
  sourceUrl: string;
  shopName: string;
  genre: string;
  prefCode: number | null;
  area: string;
  startTime: string | null; // HH:MM
  endTime: string | null;
  /** 0=本日 1=明日 2=明後日 */
  dayOffset: number;
  /** 提携先が配信している女優画像のURL */
  imageUrl: string;
};

/** 業種として使われる語（店名の中から業種を見分けるため） */
const GENRE_WORDS =
  /(メンズエステ|風俗エステ|回春エステ|エステ|ファッションヘルス|店舗型ヘルス|箱ヘル|ホテヘル|デリヘル|ヘルス|ソープ|ピンサロ|イメクラ|オナクラ|手コキ|M性感|SM|セクキャバ|キャバクラ|ニューハーフ|アロマ)$/;

export type ShopTitle = { shopName: string; genre: string; prefName: string; area: string };

/**
 * 掲載元の店名表記を分解する。次の4通りが実際に使われている:
 *   「店名 業種(都道府県/エリア)」「店名 業種(都道府県)」「店名(エリア業種)」「店名」
 * 地域・業種が読み取れない場合も、店名だけは必ず返す（都道府県は地域の区画から補う）
 */
export function parseShopTitle(title: string): ShopTitle {
  const t = title.trim();
  const empty = { genre: "", prefName: "", area: "" };

  // 「店名 業種(都道府県/エリア)」
  const full = t.match(/^(.+?)\s+([^\s(（]+)\s*[(（]([^/／()（）]+)[/／]([^)）]*)[)）]$/);
  if (full && prefCodeOfShortName(full[3].trim()) != null) {
    return { shopName: full[1].trim(), genre: normalizeGenre(full[2]), prefName: full[3].trim(), area: full[4].trim() };
  }

  // 丸括弧つきの表記を、括弧の前後に分ける
  const paren = t.match(/^(.+?)\s*[(（]([^()（）]*)[)）]\s*$/);
  const head = paren ? paren[1].trim() : t;
  const inner = paren ? paren[2].trim() : "";

  // 括弧の前が「店名 業種」の形なら、業種を切り出す
  let shopName = head;
  let genre = "";
  const headParts = head.split(/\s+/);
  if (headParts.length >= 2 && GENRE_WORDS.test(headParts[headParts.length - 1])) {
    genre = normalizeGenre(headParts.pop()!);
    shopName = headParts.join(" ");
  }

  if (!inner) return { shopName, ...empty, genre };

  // 括弧の中が「都道府県/エリア」
  const slash = inner.match(/^([^/／]+)[/／](.*)$/);
  if (slash && prefCodeOfShortName(slash[1].trim()) != null) {
    return { shopName, genre, prefName: slash[1].trim(), area: slash[2].trim() };
  }
  // 括弧の中が都道府県だけ
  if (prefCodeOfShortName(inner) != null) return { shopName, genre, prefName: inner, area: "" };
  // 括弧の中が「エリア＋業種」
  const g = inner.match(GENRE_WORDS);
  if (g) return { shopName, genre: genre || normalizeGenre(g[1]), prefName: "", area: inner.slice(0, g.index).trim() };

  // 括弧の中が地域でも業種でもない（別名・読みなど）ときは、場所の情報として採らない
  return { shopName, genre, prefName: "", area: "" };
}

/** 「14:00〜3:00」を開始・終了に分ける。時刻として読めないものは null */
export function parseTimeRange(raw: string): { start: string | null; end: string | null } {
  const m = raw.replace(/[~～]/g, "〜").match(/(\d{1,2}):(\d{2})\s*〜\s*(\d{1,2}):(\d{2})/);
  if (!m) return { start: null, end: null };
  const pad = (h: string, mi: string) => {
    const hh = Number(h) % 24; // 26:00 のような表記を 02:00 に寄せる
    return `${String(hh).padStart(2, "0")}:${mi}`;
  };
  return { start: pad(m[1], m[2]), end: pad(m[3], m[4]) };
}

const PREF_NAME_TO_CODE: Record<string, number> = {
  北海道: 1, 青森: 2, 岩手: 3, 宮城: 4, 秋田: 5, 山形: 6, 福島: 7,
  茨城: 8, 栃木: 9, 群馬: 10, 埼玉: 11, 千葉: 12, 東京: 13, 神奈川: 14,
  新潟: 15, 富山: 16, 石川: 17, 福井: 18, 山梨: 19, 長野: 20,
  岐阜: 21, 静岡: 22, 愛知: 23, 三重: 24, 滋賀: 25, 京都: 26, 大阪: 27,
  兵庫: 28, 奈良: 29, 和歌山: 30, 鳥取: 31, 島根: 32, 岡山: 33, 広島: 34,
  山口: 35, 徳島: 36, 香川: 37, 愛媛: 38, 高知: 39, 福岡: 40, 佐賀: 41,
  長崎: 42, 熊本: 43, 大分: 44, 宮崎: 45, 鹿児島: 46, 沖縄: 47,
};

export function prefCodeOfShortName(name: string): number | null {
  return PREF_NAME_TO_CODE[name.replace(/[都道府県]$/, "")] ?? null;
}

/** 1件分のカードを読み取る */
function parseFace(card: string, dayOffset: number, fallbackPref: number | null): PenibloEntry | null {
  const link = card.match(/<a href="(https:\/\/peniblo\.site\/[^"]+)"\s+title="([^"]*)"/);
  if (!link) return null;
  const shop = parseShopTitle(decode(link[2]));

  const nameMatch = card.match(/<strong>([^<]+)<\/strong>/);
  const actressName = nameMatch ? text(nameMatch[1]) : "";
  if (!actressName) return null;

  // 遅延読み込みのため data-src にも画像URLが入る
  const img = card.match(/<img[^>]*?(?:data-src|src)="(https:\/\/peniblo\.site\/[^"]+\.(?:jpe?g|png|webp))"/i);
  const tm = card.match(/<span class="tm">([^<]*)<\/span>/);
  const ar = card.match(/<span class="ar">([^<]*)<\/span>/);
  const { start, end } = parseTimeRange(tm ? text(tm[1]) : "");

  const prefCode =
    (shop.prefName ? prefCodeOfShortName(shop.prefName) : null) ??
    (ar ? prefCodeOfShortName(text(ar[1])) : null) ??
    fallbackPref;

  return {
    actressName,
    sourceUrl: decode(link[1]),
    shopName: shop.shopName,
    genre: shop.genre || "その他",
    prefCode,
    area: shop.area,
    startTime: start,
    endTime: end,
    dayOffset,
    imageUrl: img ? img[1] : "",
  };
}

export type PenibloSchedule = {
  entries: PenibloEntry[];
  /** 読み取れなかったカードの件数（取りこぼしの把握用） */
  skipped: number;
};

/** 地域別の全出勤一覧を読み取る（3日分・全都道府県） */
export function parsePenibloSchedule(html: string): PenibloSchedule {
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "");
  const entries: PenibloEntry[] = [];
  let skipped = 0;
  const seen = new Set<string>();

  // 日付ごとの区画 → 地域ごとの区画 → 1件ずつ
  const panes = body.split(/<div class="daypane"\s+data-day="(\d)"/).slice(1);
  for (let i = 0; i < panes.length; i += 2) {
    const dayOffset = Number(panes[i]);
    if (!Number.isInteger(dayOffset) || dayOffset < 0 || dayOffset > 6) continue;
    const regions = panes[i + 1].split(/<div class="region"\s+data-pref="([a-z-]+)"/);
    // 先頭は地域指定のない部分（地域タブ等）なので、対になった以降だけを見る
    for (let r = 1; r < regions.length; r += 2) {
      const fallbackPref = prefCodeOfSlug(regions[r]);
      for (const card of regions[r + 1].split(/<div class="face(?:\s+xhide)?">/).slice(1)) {
        const e = parseFace(card, dayOffset, fallbackPref);
        if (!e || !e.prefCode || !e.shopName) {
          skipped++;
          continue;
        }
        const key = `${e.actressName}|${e.shopName}|${e.dayOffset}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push(e);
      }
    }
  }
  return { entries, skipped };
}
