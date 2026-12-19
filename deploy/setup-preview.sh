#!/usr/bin/env bash
set -Eeuo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run as root'; exit 1; }
home=/var/lib/poslanie-deploy
repo="$home/repo"
command -v git >/dev/null
command -v caddy >/dev/null
id poslanie-deploy >/dev/null
[[ -d "$repo/.git" && -f "$home/.ssh/github_preview" && -f "$home/.ssh/known_hosts" ]]
# Do not replace an unrelated Caddy configuration.
if [[ -f /etc/caddy/Caddyfile ]] && grep -qvE '^([[:space:]]*#.*|[[:space:]]*)$' /etc/caddy/Caddyfile && ! grep -Fxq '# POSLANIE preview' /etc/caddy/Caddyfile; then
 echo 'Caddyfile contains another configuration; keep it and configure the preview manually.'; exit 1
fi
install -d -o poslanie-deploy -g poslanie-deploy -m 755 /var/www/poslanie /var/www/poslanie/releases
install -d -m 755 /usr/local/lib/poslanie
install -m 755 "$repo/deploy/update-preview.sh" /usr/local/lib/poslanie/update-preview.sh
cat >/etc/systemd/system/poslanie-preview.service <<'UNIT'
[Unit]
Description=Fetch and publish POSLANIE static preview
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
User=poslanie-deploy
Group=poslanie-deploy
UMask=0022
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/poslanie-deploy /var/www/poslanie
ExecStart=/usr/local/lib/poslanie/update-preview.sh
UNIT
cat >/etc/systemd/system/poslanie-preview.timer <<'UNIT'
[Unit]
Description=Update POSLANIE preview every minute
[Timer]
OnBootSec=20s
OnUnitInactiveSec=60s
Unit=poslanie-preview.service
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl start poslanie-preview.service
test -f /var/www/poslanie/current/index.html
tmp=$(mktemp)
trap 'rm -f -- "$tmp"' EXIT
cat >"$tmp" <<'CADDY'
# POSLANIE preview
:80 {
 root * /var/www/poslanie/current
 header {
  X-Robots-Tag "noindex, nofollow"
  X-Content-Type-Options nosniff
  Referrer-Policy no-referrer
  Cache-Control "no-store"
 }
 encode gzip
 file_server
}
CADDY
caddy validate --config "$tmp" --adapter caddyfile
cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-poslanie 2>/dev/null || true
install -m 644 "$tmp" /etc/caddy/Caddyfile
systemctl enable --now caddy
systemctl reload caddy
systemctl enable --now poslanie-preview.timer
curl -fsS http://127.0.0.1/ >/dev/null
echo 'POSLANIE preview is running on HTTP port 80. Do not enter real personal data.'
