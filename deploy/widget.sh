#!/bin/bash
# Phone widget of the editor (server/frl_widget.py): daily totals written every 10 minutes, and a small API that gives
# them only to a device approved by hand (frl-widget valider CODE). Called by deploy/vps.sh, before nginx; can be run
# alone. The nginx part is a snippet included by the vhost.
set -euo pipefail
DIR=/var/www/francerouelibre
LIB=/var/lib/francerouelibre
sudo -n install -d -o www-data -g www-data -m 700 "$LIB/widget"
printf '#!/bin/sh\nexec sudo -n -u www-data /usr/bin/python3 %s "$@"\n' "$DIR/server/frl_widget.py" | sudo -n tee /usr/local/bin/frl-widget > /dev/null
sudo -n chmod 755 /usr/local/bin/frl-widget
sudo -n tee /etc/systemd/system/francerouelibre-widget.service > /dev/null <<UNIT
[Unit]
Description=FranceRoueLibre phone widget API (deploy/widget.sh)
After=network.target

[Service]
User=www-data
ExecStart=/usr/bin/python3 $DIR/server/frl_widget.py servir --port 8019
Restart=on-failure
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=$LIB/widget
ProtectHome=yes
PrivateTmp=yes
MemoryMax=100M
CPUQuota=20%
Nice=10

[Install]
WantedBy=multi-user.target
UNIT
sudo -n tee /etc/systemd/system/francerouelibre-widget-totaux.service > /dev/null <<UNIT
[Unit]
Description=FranceRoueLibre daily totals for the phone widget (deploy/widget.sh)

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 $DIR/server/frl_widget.py collecter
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
sudo -n tee /etc/nginx/snippets/francerouelibre-widget.conf > /dev/null <<'NGX'
# Phone widget of the editor (deploy/widget.sh); not in the access log
location = /api/widget {
    limit_req zone=frl_api burst=10 nodelay; limit_req_status 429;
    access_log off;
    proxy_pass http://127.0.0.1:8019; proxy_read_timeout 10s;
}
NGX
sudo -n systemctl daemon-reload
sudo -n systemctl start francerouelibre-widget-totaux.service
sudo -n systemctl enable --now --quiet francerouelibre-widget-totaux.timer
sudo -n systemctl enable --quiet francerouelibre-widget
sudo -n systemctl restart francerouelibre-widget
echo "widget API: $(systemctl is-active francerouelibre-widget)"
