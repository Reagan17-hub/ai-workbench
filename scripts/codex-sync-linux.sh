#!/usr/bin/env bash
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
runtime="$HOME/.ai-workbench-codex"
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
name=aiw-codex-upload
node_bin="$(command -v node)"
if [[ -n "${AIW_CODEX_CONNECTOR_DIR:-}" || ! "$node_bin" =~ ^/[a-zA-Z0-9_./+-]+$ ]]; then
  echo "定时器使用默认配对目录及无空格的 Node 绝对路径。" >&2
  exit 1
fi

case "${1:-}" in
  pause) systemctl --user disable --now "$name.timer"; systemctl --user stop "$name.service"; exit ;;
  resume) systemctl --user enable --now "$name.timer"; exit ;;
  status) systemctl --user list-timers --all "$name.timer"; journalctl --user -u "$name.service" -n 6 --no-pager; exit ;;
  sync) exec "$node_bin" "$runtime/sync.mjs" sync local ;;
  setup-quota|setup-usage) test "$#" = 2 || { echo "请提供 Workbench 根地址" >&2; exit 1; } ;;
  *) echo "用法：$0 {setup-quota|setup-usage} <网站根地址> 或 {pause|resume|status|sync}" >&2; exit 1 ;;
esac

codex_bin="$(command -v codex)"
mkdir -p "$runtime" "$units"
temp="$(mktemp "$runtime/connector-XXXXXXXX.mjs")"
trap 'rm -f -- "$temp"' EXIT
"$root/node_modules/.bin/esbuild" "$root/scripts/codex-connector.ts" --bundle --platform=node --format=esm --outfile="$temp" --log-level=error
if [[ "$1" == setup-usage ]]; then
  echo "上传当前 Codex 账号的每日模型用量，回溯 8 天，数字计入团队排行。"
fi
"$node_bin" "$temp" "$1" local "$2" "$codex_bin"
mv -- "$temp" "$runtime/sync.mjs"
cat > "$units/$name.service" <<UNIT
[Unit]
Description=AI Workbench personal Codex sync
[Service]
Type=oneshot
UMask=0077
WorkingDirectory=%h/.ai-workbench-codex
ExecStart=$node_bin %h/.ai-workbench-codex/sync.mjs background local
TimeoutStartSec=120
UNIT
cat > "$units/$name.timer" <<'UNIT'
[Unit]
Description=Sync Codex quota and optional usage every five minutes
[Timer]
OnActiveSec=1min
OnUnitActiveSec=5min
AccuracySec=10s
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now "$name.timer"
echo "已启用每 5 分钟自动检查，使用 $0 status 查看回执。"
