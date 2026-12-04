-- 取り込み元の種類に peniblo を足す。既にある場合は何もしない（何度流しても同じ結果にする）
ALTER TYPE "public"."source_kind" ADD VALUE IF NOT EXISTS 'peniblo';