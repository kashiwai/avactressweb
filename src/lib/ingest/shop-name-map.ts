// お客様からいただいた「店の掲載名 → AV女優名」の対応表。
//
// 虎の穴・風神会館は、女の子をAV名義ではなく「最高傑作単体」のような
// 掲載名で載せているため、機械では読み取れない。
// この表はお客様が店の公開情報と突き合わせて作られたもので、
// 取り込みより確かな情報として扱う（取り込みで上書きしない）。
//
// 受領日: 2026-12-09（お客様より直接ご提供）
import "server-only";

export type ShopNameMapEntry = {
  /** どの店の掲載名か（報告に出す呼び名） */
  shop: string;
  /** データベース上のお店を探すための店名 */
  shopName: string;
  /** 店名の別の言い方（登録名が違うことがあるため、短い順に試す） */
  shopAliases?: string[];
  /** お店の都道府県（同じ店名が他県にもあるため必ず指定する） */
  prefCode: number;
  /** お店の地域（見つからないときに作るため） */
  area: string;
  /** お店の業種（見つからないときに作るため） */
  genre: string;
  /** 店に載っている名前（源氏名） */
  displayName: string;
  /** AV女優としての名前 */
  actressName: string;
  /** 同じ人の別の芸名（改名・メーカーごとの別名） */
  aliases?: string[];
  /** 在籍中か退店済みか */
  status: "active" | "left";
  /** 根拠となる店のページ */
  sourceUrl: string;
};

/**
 * 掲載名がそのままAV女優名の人たち（虎の穴）。
 * 変換は要らないが、在籍として確実に登録するために表に載せる。
 */
const TORANOANA_SAME_NAME: ReadonlyArray<readonly [string, string]> = [
  ["AIKA", "5956"],
  ["一ノ瀬恋", "19366"],
  ["推川ゆうり", "463"],
  ["乙葉ななせ", "11377"],
  ["桐嶋りの", "4895"],
  ["桜井あゆ", "18594"],
  ["田中ねね", "11247"],
  ["千鶴えま", "20494"],
  ["なつめ愛莉", "10096"],
  ["乃木絢愛", "12436"],
  ["初音みのり", "2896"],
  ["桃谷エリカ", "2168"],
];

/** 虎の穴の「掲載名 → AV名義」。[掲載名, AV名義, 店ページのid, 別名...] */
const TORANOANA_MAPPED: ReadonlyArray<readonly [string, string, string, ...string[]]> = [
  ["AV専属激カワ新人", "恋月のあ", "21017"],
  ["FC動画AV一位美女", "桃果あかり", "13129"],
  ["Gの奇跡純白美女", "有坂唯", "19152"],
  ["YUINA", "滝ゆいな", "20101"],
  ["圧巻のKカップ単体", "白浜のぞみ", "16519"],
  ["一華（いちか）", "瀬田一花", "14989"],
  ["香椎リア", "香椎りあ", "5150"],
  ["神級激かわAV美少女", "日向由奈", "21004"],
  ["奇跡の大物女優", "めぐり", "13049", "藤浦めぐ"],
  ["究極スタイルAV美女", "Soa", "21557", "藤崎そあ"],
  ["究極美女単体", "朝日奈かれん", "15843"],
  ["激推し超美専属女優", "星宮一花", "16384"],
  ["国宝級現役単体", "小宵こなん", "13332"],
  ["国民的アイドル級AV", "白川ゆず", "17360"],
  ["極美乳ドスケベボディ", "碧波しずく", "19940"],
  ["最高傑作単体", "藤森里穂", "12344"],
  ["絶賛売出し中新人AV", "本城はな", "16685"],
  ["大手デビュー単体AV", "望月りんね", "20060"],
  ["超新星爆売れ単体AV", "藤咲舞", "17759"],
  ["超大物AV女優", "星美りか", "10341"],
  ["超超超美少女単体AV", "花柳杏奈", "16936"],
  ["つばさ", "宮本聡美", "16410"],
  ["ド級の性欲美少女単体", "日向なつ", "21141"],
  ["なぎ", "星空ねる", "20867"],
  ["人気最高潮美少女AV", "倉本すみれ", "19898"],
  ["人気爆発中現役AV", "木下ひまり", "10489", "花沢ひまり"],
  ["のの", "観月あいな", "17395"],
  ["爆乳超絶有名単体", "夢見るぅ", "15010"],
  ["美少女界代表元AV", "二宮ひかり", "20324"],
  ["ふわり", "小鈴みかん", "17771"],
  ["みか", "逢坂希穂", "18687"],
  ["みひな", "永井みひな", "10841"],
  ["元グラドル超有名AV", "稲森美優", "19930"],
  ["ゆいは", "加藤結衣", "13659"],
  ["リラ", "沙和れもん", "19300"],
  ["麗しの天然Fカップ美新人", "白石純", "21587"],
  ["れむ", "御坂りあ", "20802"],
];

/** 風神会館の「掲載名 → AV名義」。[掲載名, AV名義, 店ページのid, 別名...] */
const FUJIN_MAPPED: ReadonlyArray<readonly [string, string, string, ...string[]]> = [
  ["あいの", "橘凛花", "16474"],
  ["あのちゃん", "羽月乃蒼", "14527"],
  ["あんず", "優花杏", "21395"],
  ["えむ 某店伝説の殿堂入りAV女優", "星月えむ", "20071"],
  ["おもち K乳現役アイドルAV", "桜坂ちむ", "19514"],
  ["かごちゃん", "雅子りな", "15950"],
  ["小雪", "猫宮みけ", "21388"],
  ["さり", "澪奈あすみ", "19988"],
  ["皇ゆず", "皇ゆず", "12250"],
  ["ななせ", "七瀬そら", "17914"],
  ["ななみ 蛇舌神業AV女優", "金森聖良", "18932"],
  ["ののaka虎の穴", "観月あいな", "18950"],
  ["羽琉", "みなと羽琉", "17102"],
  ["風神激震有名AV女優", "琴音華", "20124"],
  ["ふわり", "桜庭にいな", "20421", "桜井にいな"],
  ["ふわりaka虎の穴", "小鈴みかん", "20659"],
  ["まや", "篠宮花音", "17213"],
  ["澪", "ひなた澪", "9582"],
  ["める 凌駕するJカップ女優", "星七ななみ", "20306"],
  ["ゆうひ", "藤咲りく", "21261"],
  ["ゆうり", "若月もあ", "17024"],
  ["夢子 G乳セクシー女優", "百合川みおり", "20450"],
  ["りの", "葵井優葵", "12425"],
  ["りんかaka虎の穴", "りんか", "19671"],
  ["るな", "白石るな", "19567"],
  ["わこ", "稲森ゆうひ", "17986"],
];

const toranoanaUrl = (id: string) => `https://tora-ana.jp/detail.php?id=${id}`;
const fujinUrl = (id: string) => `https://shinjuku-deri.com/girls/profile/index.php?id=${id}`;

// ─────────────────────────────────────────────────────────────
// ウルトラグループ（11店）・E+グループ（9店）
//   受領日: 2026-12-09（お客様より直接ご提供）
//   表の形は「AV名義（源氏名）」。括弧の外がAV女優名、中が店の掲載名。
//   先にいただいた虎の穴・風神会館の表と突き合わせて確認済み
//   （碧波しずく・優花杏・稲森ゆうひ・篠宮花音・りんかが両方の表で一致）。
//   括弧が無い人は、店でもAV名義のまま載っているものとして扱う。
//   「ほか◯人」と書かれていた分は、名前が分からないため登録しない。
// ─────────────────────────────────────────────────────────────

const ULTRA_GROUP_URL = "https://ultra-group.site/";

/** [AV名義, 源氏名（空なら掲載名もAV名義）, 退店かどうか] */
type Girl = readonly [string, string, boolean?];

const ULTRA: ReadonlyArray<{ shopName: string; shopAliases?: string[]; prefCode: number; area: string; genre: string; girls: ReadonlyArray<Girl> }> = [
  {
    shopName: "ウルトラプラチナム",
    prefCode: 13,
    area: "新宿",
    genre: "デリヘル",
    girls: [
      ["小栗操", "ひかり"],
      ["尾崎えりか", "白金みつり"],
      ["桜庭りおな", "月野あいな"],
      ["渋沢りえる", "財前あきら"],
      ["辻さくら", "星空つばさ"],
      ["真白さら", "一葉さつき"],
      ["宮澤めぐ", "早川まいか"],
    ],
  },
  { shopName: "ウルトラグレイス24", prefCode: 13, area: "新宿", genre: "ホテヘル", girls: [["橘未来", "野良ねこ"]] },
  { shopName: "ウルトラセレクション", prefCode: 13, area: "蒲田", genre: "デリヘル", girls: [["姫乃めい", "姫野おもち"]] },
  {
    shopName: "ウルトラギャラクシー",
    prefCode: 13,
    area: "蒲田",
    genre: "デリヘル",
    girls: [
      ["鳥越はな", "ゆか"],
      ["こにし愛花", "なつみ"],
    ],
  },
  {
    shopName: "ウルトラセレブリティ",
    prefCode: 13,
    area: "蒲田",
    genre: "人妻デリヘル",
    girls: [
      ["日比野暖", "ひなた"],
      ["リアナ滝口", "ありな"],
      ["りんか", "聖りんか", true],
    ],
  },
  {
    shopName: "ウルトラブレイズ",
    prefCode: 13,
    area: "錦糸町",
    genre: "デリヘル",
    girls: [
      ["稲森ゆうひ", "", true],
      ["姫乃うるは", "うるは", true],
      ["能城星華", "", true],
      ["有馬すず", "", true],
      ["篠宮花音", "かのん", true],
    ],
  },
  {
    shopName: "ウルトラハピネス",
    prefCode: 13,
    area: "錦糸町",
    genre: "デリヘル",
    girls: [
      ["姫乃うるは", "うるは", true],
      ["永山遥", "赤井もえ", true],
    ],
  },
  {
    shopName: "五反田ウルトラファンタジー",
    shopAliases: ["ウルトラファンタジー"],
    prefCode: 13,
    area: "五反田",
    genre: "デリヘル",
    girls: [
      ["優花杏", "桜咲りあら", true],
      ["雪咲すみれ", "真白みゆ", true],
      ["藤北真緒", "", true],
      ["笹原うらら", "", true],
    ],
  },
  {
    shopName: "ウルトラロイヤル",
    prefCode: 13,
    area: "五反田",
    genre: "デリヘル",
    girls: [
      ["碧波しずく", "三笠とき", true],
      ["周防紀架", "香-Kou-", true],
      ["白石せいら", "", true],
      ["葉月れい", "神楽ゆうり", true],
    ],
  },
  // ウルトラドリーム（ホテヘル／新宿）・ウルトラホワイト（デリヘル／五反田）は
  // 確認できる名義が無いため登録しない
];

/** E+グループ（9店）。すべてデリヘル */
const EPLUS: ReadonlyArray<{ shopName: string; shopAliases?: string[]; prefCode: number; area: string; url: string; girls: ReadonlyArray<Girl> }> = [
  {
    shopName: "E+アイドルスクール新宿・歌舞伎町店",
    shopAliases: ["E+アイドルスクール歌舞伎町", "E+アイドルスクール新宿"],
    prefCode: 13,
    area: "新宿",
    url: "https://luxurynight.tokyo/eplusidol/",
    girls: [
      ["雪咲すみれ", "えみ"],
      ["中瀬のぞみ", "えま"],
      ["千咲のどか", "のどか"],
      ["七星ユリア", "すぅ"],
    ],
  },
  {
    shopName: "E+アイドルスクール池袋店",
    prefCode: 13,
    area: "池袋",
    url: "https://luxurynight.tokyo/eplusidol/",
    girls: [
      ["雛乃ゆな", "ゆん"],
      ["雪咲すみれ", "えみ"],
      ["美雲そら", "そら", true],
    ],
  },
  {
    shopName: "E+アイドルスクール錦糸町",
    prefCode: 13,
    area: "錦糸町",
    url: "https://www.avfuuzoku.com/sp/detail.php?id=9964",
    girls: [
      ["相月菜緒", "ななみ"],
      ["音花さくら", "みるく"],
    ],
  },
  {
    shopName: "E+アイドルスクール船橋店",
    prefCode: 12,
    area: "船橋",
    url: "https://luxurynight.tokyo/eplusidol/",
    girls: [
      ["三葉せり", ""],
      ["一ノ瀬結虹", "ゆに", true],
    ],
  },
  {
    shopName: "E+アイドルスクール埼玉・大宮店",
    shopAliases: ["E+アイドルスクール大宮", "E+アイドルスクール埼玉"],
    prefCode: 11,
    area: "大宮",
    url: "https://luxurynight.tokyo/eplusidol/",
    girls: [
      ["卯佐美りん", "もな"],
      ["愛宝すず", "おすず"],
    ],
  },
  {
    shopName: "E+アイドルスクール千葉店",
    shopAliases: ["E+アイドルスクール千葉"],
    prefCode: 12,
    area: "栄町",
    url: "https://luxurynight.tokyo/eplusidol/",
    girls: [["一ノ瀬結虹", "あお", true]],
  },
  {
    shopName: "E+五反田店",
    prefCode: 13,
    area: "五反田",
    url: "https://fuuav.com/eplusshinagawa-girllist/",
    girls: [
      ["葉月れい", "れい"],
      ["双葉くるみ", ""],
      ["瀬崎彩音", ""],
      ["彩音めぐみ", "めぐみ"],
      ["上坂めい", "りの"],
    ],
  },
  // E+錦糸町（上のアイドルスクール錦糸町とは別の店）は
  // 個別の名義が未確認のため登録しない
];

/** お客様からいただいた対応表の全件 */
export const SHOP_NAME_MAP: ReadonlyArray<ShopNameMapEntry> = [
  ...TORANOANA_SAME_NAME.map(([name, id]) => ({
    shop: "虎の穴",
    shopName: "虎の穴",
    prefCode: 13,
    area: "渋谷",
    genre: "ソープ",
    displayName: name,
    actressName: name,
    status: "active" as const,
    sourceUrl: toranoanaUrl(id),
  })),
  ...TORANOANA_MAPPED.map(([displayName, actressName, id, ...aliases]) => ({
    shop: "虎の穴",
    shopName: "虎の穴",
    prefCode: 13,
    area: "渋谷",
    genre: "ソープ",
    displayName,
    actressName,
    aliases: aliases.length ? aliases : undefined,
    status: "active" as const,
    sourceUrl: toranoanaUrl(id),
  })),
  ...FUJIN_MAPPED.map(([displayName, actressName, id, ...aliases]) => ({
    shop: "風神会館",
    shopName: "風神会館",
    prefCode: 13,
    area: "新宿",
    genre: "デリヘル",
    displayName,
    actressName,
    aliases: aliases.length ? aliases : undefined,
    status: "active" as const,
    sourceUrl: fujinUrl(id),
  })),
  ...ULTRA.flatMap((s) =>
    s.girls.map(([actressName, displayName, left]) => ({
      shop: "ウルトラグループ",
      shopName: s.shopName,
      shopAliases: s.shopAliases,
      prefCode: s.prefCode,
      area: s.area,
      genre: s.genre,
      displayName: displayName || actressName,
      actressName,
      status: (left ? "left" : "active") as "active" | "left",
      sourceUrl: ULTRA_GROUP_URL,
    })),
  ),
  ...EPLUS.flatMap((s) =>
    s.girls.map(([actressName, displayName, left]) => ({
      shop: "E+グループ",
      shopName: s.shopName,
      shopAliases: s.shopAliases,
      prefCode: s.prefCode,
      area: s.area,
      genre: "デリヘル",
      displayName: displayName || actressName,
      actressName,
      status: (left ? "left" : "active") as "active" | "left",
      sourceUrl: s.url,
    })),
  ),
];

/** 店ごとの件数（取り込みの報告に使う） */
export function shopNameMapCounts(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of SHOP_NAME_MAP) out[e.shop] = (out[e.shop] ?? 0) + 1;
  return out;
}
