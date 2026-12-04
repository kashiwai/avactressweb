-- 女優の別名（改名・メーカーごとの別名）を持たせる。お客様は古い名前で探すため検索の対象にする
ALTER TABLE "actresses" ADD COLUMN IF NOT EXISTS "aliases" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- 店名の表記ゆれを吸収した照合キー。まず列だけ用意する（中身は取り込みで埋める）
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "match_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- 照合キーの重複を防ぐ一意制約は、既にあるお店の照合キーを埋めて重複をまとめた後に付ける。
-- ここで付けると、照合キーが空のまま重複して失敗するため、別の手順（/api/cron/shop-keys）で行う
CREATE INDEX IF NOT EXISTS "shops_pref_matchkey_idx" ON "shops" USING btree ("pref_code","match_key");
