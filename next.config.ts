import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 使っていない画像の自動変換の入口 (/_next/image) を閉じる (この入口を狙う重大な弱点が続けて見つかっているため)。
  // next/image を使い始めても表示はそのまま (変換せずに元の画像を出す)。変換を使うときは、ここの3行を消す
  images: { unoptimized: true },
  // 本番方式 (npm run serve) の組み立て先を開発用と分ける。未設定なら従来どおり .next
  distDir: process.env.NEXT_DIST_DIR || ".next",
  /* config options here */
};

export default nextConfig;
