#!/bin/bash
# Phone widget of the editor (server/frl_widget.py): daily totals written every 10 minutes, and a small API that gives
# them only to a device approved by hand (frl-widget valider CODE). Called by deploy/vps.sh, before nginx; can be run
# alone. The API has its own account and no network: nginx reaches it through a Unix socket opened by systemd.
set -euo pipefail
DIR=/var/www/francerouelibre
LIB=/var/lib/francerouelibre
id frl-widget >/dev/null 2>&1 || sudo -n useradd --system --home-dir "$LIB/widget" --no-create-home --shell /usr/sbin/nologin frl-widget
sudo -n install -d -o frl-widget -g frl-widget -m 700 "$LIB/widget"
sudo -n chown -R frl-widget:frl-widget "$LIB/widget"
printf '#!/bin/sh\nexec sudo -n -u frl-widget /usr/bin/python3 -B %s "$@"\n' "$DIR/server/frl_widget.py" | sudo -n tee /usr/local/bin/frl-widget > /dev/null
sudo -n chmod 755 /usr/local/bin/frl-widget
sudo -n tee /etc/systemd/system/francerouelibre-widget.socket > /dev/null <<UNIT
[Unit]
Description=FranceRoueLibre phone widget API (socket, nginx seul)

[Socket]
ListenStream=/run/francerouelibre-widget.sock
SocketUser=www-data
SocketGroup=www-data
SocketMode=0600

[Install]
WantedBy=sockets.target
UNIT
sudo -n tee /etc/systemd/system/francerouelibre-widget.service > /dev/null <<UNIT
[Unit]
Description=FranceRoueLibre phone widget API (deploy/widget.sh)
Requires=francerouelibre-widget.socket
After=francerouelibre-widget.socket

[Service]
User=frl-widget
Group=frl-widget
Environment=TZ=Europe/Paris PYTHONDONTWRITEBYTECODE=1
ExecStart=/usr/bin/python3 $DIR/server/frl_widget.py servir
Restart=on-failure
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectProc=invisible
ProcSubset=pid
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
IPAddressDeny=any
CapabilityBoundingSet=
ReadWritePaths=$LIB/widget
InaccessiblePaths=-/var/lib/biodevs-outreach -/var/lib/biodevs-auth -/var/lib/biodevs-compta -/var/lib/private -/etc/letsencrypt -/etc/francerouelibre -/var/log -/srv
UMask=0077
MemoryMax=100M
TasksMax=64
CPUQuota=25%
Nice=10
UNIT
sudo -n tee /etc/systemd/system/francerouelibre-widget-totaux.service > /dev/null <<UNIT
[Unit]
Description=FranceRoueLibre daily totals for the phone widget (deploy/widget.sh)

[Service]
Type=oneshot
Environment=PYTHONDONTWRITEBYTECODE=1
ExecStart=/usr/bin/python3 $DIR/server/frl_widget.py collecter
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectProc=invisible
ProcSubset=pid
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
IPAddressDeny=any
CapabilityBoundingSet=CAP_DAC_READ_SEARCH CAP_DAC_OVERRIDE CAP_CHOWN
ReadWritePaths=$LIB/stats
Nice=15
IOWeight=20
UNIT
sudo -n tee /etc/systemd/system/francerouelibre-widget-totaux.timer > /dev/null <<UNIT
[Unit]
Description=FranceRoueLibre daily totals for the phone widget

[Timer]
OnCalendar=*:04/10
Persistent=true

[Install]
WantedBy=timers.target
UNIT
echo 'limit_req_zone $binary_remote_addr zone=frl_widget:1m rate=30r/m;' | sudo -n tee /etc/nginx/conf.d/francerouelibre-widget-limit.conf > /dev/null
sudo -n tee /etc/nginx/snippets/francerouelibre-widget.conf > /dev/null <<'NGX'
# Phone widget of the editor (deploy/widget.sh); not in the access log
location = /api/widget {
    limit_except GET { deny all; }
    limit_req zone=frl_widget burst=20 nodelay; limit_req_status 429;
    client_max_body_size 1k; access_log off;
    proxy_pass http://unix:/run/francerouelibre-widget.sock:/; proxy_read_timeout 10s;
}
NGX
sudo -n systemctl daemon-reload
sudo -n systemctl disable --quiet francerouelibre-widget.service 2>/dev/null || true
sudo -n systemctl stop francerouelibre-widget.service
sudo -n systemctl enable --quiet francerouelibre-widget.socket
sudo -n systemctl restart francerouelibre-widget.socket
sudo -n systemctl restart francerouelibre-widget.service
sudo -n systemctl start francerouelibre-widget-totaux.service
sudo -n systemctl enable --now --quiet francerouelibre-widget-totaux.timer
sudo -n nginx -t 2>&1 | tail -1
sudo -n nginx -t 2>/dev/null && sudo -n systemctl reload nginx
echo "widget API: $(systemctl is-active francerouelibre-widget)"
