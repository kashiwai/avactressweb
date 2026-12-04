#!/bin/bash
# 手元のパソコンで、取り込みを10分ごとに呼び出すための台本
#   本番（Vercel）へ公開すれば vercel.json の設定で自動実行されるため、この台本は不要です。
#   公開までの間、手元で毎日取り込みたいときに使います。
#
# 使い方:
#   1) サイトを起動しておく:  cd site && bun run start   （または bun run dev）
#   2) 自動実行を登録する:    bash scripts/cron-local.sh install
#   3) 状態を見る:            bash scripts/cron-local.sh status
#   4) 止める:                bash scripts/cron-local.sh uninstall
set -euo pipefail

cd "$(dirname "$0")/.."
SITE_DIR="$(pwd)"
LABEL="com.avshukkin.ingest"
SERVER_LABEL="com.avshukkin.server"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SERVER_PLIST="$HOME/Library/LaunchAgents/$SERVER_LABEL.plist"
BUN_BIN="$(command -v bun || echo "$HOME/.bun/bin/bun")"
LOG_DIR="$SITE_DIR/.cron-logs"
PORT="${PORT:-3310}"

load_secret() {
  if [ ! -f .env.local ]; then
    echo "設定ファイル .env.local が見つかりません。" >&2
    exit 1
  fi
  CRON_SECRET="$(grep '^CRON_SECRET=' .env.local | head -1 | cut -d= -f2- || true)"
  if [ -z "${CRON_SECRET:-}" ]; then
    echo "CRON_SECRET が .env.local に設定されていません。" >&2
    exit 1
  fi
}

case "${1:-run}" in
  run)
    load_secret
    mkdir -p "$LOG_DIR"
    echo "[$(date '+%F %T')] 取り込みを呼び出します" >>"$LOG_DIR/ingest.log"
    curl -sS -m 290 -H "Authorization: Bearer $CRON_SECRET" \
      "http://localhost:$PORT/api/cron/ingest" >>"$LOG_DIR/ingest.log" 2>&1 || \
      echo "[$(date '+%F %T')] 呼び出しに失敗しました（サイトが起動しているか確認してください）" >>"$LOG_DIR/ingest.log"
    echo "" >>"$LOG_DIR/ingest.log"
    ;;

  install)
    load_secret
    mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"

    # サイト本体も自動で起動・復帰するようにする（落ちても launchd が起こし直す）
    cat >"$SERVER_PLIST" <<SERVER_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$SERVER_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$BUN_BIN</string>
    <string>run</string>
    <string>start</string>
    <string>--</string>
    <string>--port</string>
    <string>$PORT</string>
  </array>
  <key>WorkingDirectory</key><string>$SITE_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG_DIR/server.out.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/server.err.log</string>
</dict>
</plist>
SERVER_EOF
    launchctl unload "$SERVER_PLIST" 2>/dev/null || true
    launchctl load "$SERVER_PLIST"

    cat >"$PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$SITE_DIR/scripts/cron-local.sh</string>
    <string>run</string>
  </array>
  <key>StartInterval</key><integer>600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG_DIR/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/launchd.err.log</string>
</dict>
</plist>
PLIST_EOF
    launchctl unload "$PLIST" 2>/dev/null || true
    launchctl load "$PLIST"
    echo "登録しました。"
    echo "  ・サイト本体: 自動で起動し、落ちても起こし直します（ポート ${PORT}）"
    echo "  ・取り込み  : 10分ごとに呼び出します"
    echo "  記録: $LOG_DIR/ingest.log"
    echo "  注意: このパソコンが起動していて、スリープしていない間だけ動きます。"
    echo "        夜間など、スリープ中は取り込みが止まります。本番へ公開すれば24時間動きます。"
    ;;

  uninstall)
    launchctl unload "$PLIST" 2>/dev/null || true
    launchctl unload "$SERVER_PLIST" 2>/dev/null || true
    rm -f "$PLIST" "$SERVER_PLIST"
    echo "自動実行とサイト本体の自動起動を止めました。"
    ;;

  status)
    # launchctl list は実行中の一瞬を取り逃すことがあるため、登録そのものを見る
    if launchctl print "gui/$(id -u)/$SERVER_LABEL" >/dev/null 2>&1; then
      echo "サイト本体: 自動起動あり"
    else
      echo "サイト本体: 自動起動なし"
    fi
    if curl -sS -o /dev/null -m 5 "http://localhost:$PORT/" 2>/dev/null; then
      echo "サイト応答: あり（ポート ${PORT}）"
    else
      echo "サイト応答: なし（ポート ${PORT}）"
    fi
    if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then
      echo "取り込みの自動実行: 登録済み（10分ごと）"
    else
      echo "取り込みの自動実行: 未登録"
    fi
    # 最後に取り込めた時刻と、そこからの経過を出す（止まっていたことに気づけるように）
    if [ -f "$LOG_DIR/ingest.log" ]; then
      LAST="$(grep "取り込みを呼び出します" "$LOG_DIR/ingest.log" | tail -1 | sed "s/^\[\(.*\)\].*/\1/")"
      if [ -n "$LAST" ]; then
        LAST_EPOCH="$(date -j -f "%Y-%m-%d %H:%M:%S" "$LAST" +%s 2>/dev/null || echo 0)"
        if [ "$LAST_EPOCH" != "0" ]; then
          MINS=$(( ( $(date +%s) - LAST_EPOCH ) / 60 ))
          if [ "$MINS" -gt 60 ]; then
            echo "最後の取り込み: ${LAST}（${MINS}分前） ※1時間以上空いています。パソコンがスリープしていた可能性があります"
          else
            echo "最後の取り込み: ${LAST}（${MINS}分前）"
          fi
        fi
      fi
      FAILS="$(grep -c "呼び出しに失敗" "$LOG_DIR/ingest.log" || true)"
      [ "${FAILS:-0}" -gt 0 ] && echo "これまでの失敗: ${FAILS}回"
    fi
    [ -f "$LOG_DIR/ingest.log" ] && { echo "--- 直近の記録 ---"; tail -12 "$LOG_DIR/ingest.log"; }
    ;;

  *)
    echo "使い方: bash scripts/cron-local.sh [run|install|uninstall|status]" >&2
    exit 1
    ;;
esac
