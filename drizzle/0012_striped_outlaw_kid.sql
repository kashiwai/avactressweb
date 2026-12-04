-- 取り込み元の種類に peniblo（提携先）を足す。既にある場合は何もしない
ALTER TYPE "public"."source_kind" ADD VALUE IF NOT EXISTS 'peniblo';--> statement-breakpoint
-- 店名の表記ゆれを吸収した照合キー。まず列だけ用意する（中身は取り込みで埋める）
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "match_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- 「同じ都道府県に同じ店は1つだけ」という一意の制約は、既にあるお店の照合キーを埋めて
-- 重複をまとめた後に /api/cron/shop-keys が付ける。
-- ここで付けると、照合キーが空のまま重複していて必ず失敗する
CREATE INDEX IF NOT EXISTS "shops_pref_matchkey_idx" ON "shops" USING btree ("pref_code","match_key");
