import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "drizzle-kit";

// 接続先は環境変数から取る。
// Vercel では環境変数が最初から入っているのでそのまま使う。
// 手元では .env.local に書いてあるため、入っていないときだけ読み込む
// （drizzle-kit は Next.js と違って .env を自動で読まない）。
if (!process.env.DATABASE_URL) {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(process.cwd(), name);
    if (!fs.existsSync(file)) continue;
    process.loadEnvFile(file);
    if (process.env.DATABASE_URL) break;
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error(
    "データベースの接続先（DATABASE_URL）が設定されていません。手元では .env.local に、本番では Vercel の環境変数に設定してください。",
  );
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL },
});
