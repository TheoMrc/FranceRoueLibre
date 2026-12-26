#!/usr/bin/env python3
"""Chiffres du tableau de bord sur le téléphone de l'éditeur (widget) : par jour, questions à la Loupe, coût, visites.
Totaux seulement : ni question, ni lecteur, ni adresse IP. Installé par deploy/widget.sh.

  frl-widget collecter        (root, minuteur systemd toutes les 10 min) écrit les totaux des 30 derniers jours
  frl-widget servir           petite API derrière nginx (/api/widget), sous son propre compte, sans accès réseau
  frl-widget codes            les appareils validés et ceux qui attendent
  frl-widget valider CODE     autorise l'appareil qui affiche ce code
  frl-widget revoquer NOM     retire un appareil (NOM : les 8 premiers caractères montrés par « codes »)

Un appareil inconnu reçoit un identifiant tiré au hasard et un code à six chiffres, et rien d'autre. Il n'a les
chiffres qu'une fois son code validé ici, à la main. Seule l'empreinte SHA-256 de l'identifiant est gardée."""
import argparse, collections, contextlib, datetime as dt, fcntl, glob, gzip, hashlib, http.server, json, os, re, secrets
import shutil, socket, socketserver, subprocess, sys, time
from zoneinfo import ZoneInfo

DATA = '/var/lib/francerouelibre/stats/widget.json'
DEVICES = '/var/lib/francerouelibre/widget/appareils.json'
JOURNAL = '/var/lib/francerouelibre-assistant/journal'
STATS = os.path.join(os.path.dirname(os.path.realpath(__file__)), 'frl_stats.py')
PARIS = ZoneInfo('Europe/Paris')
GROUPE = 'frl-widget'
DAYS, WAIT, MAX_WAIT = 30, 86400, 200   # jours montrés ; un code vaut 24 h ; 200 codes en attente au plus
OUBLI = 90 * 86400                     # un appareil validé qui ne vient plus depuis 90 jours perd son accès
IDENT = re.compile(r'^[A-Za-z0-9_-]{43}$')


# --- totaux -----------------------------------------------------------------------------------------------------------
def paris_day(stamp):
    d = dt.datetime.fromisoformat(str(stamp))   # la Loupe écrit en UTC, sans décalage
    return (d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).astimezone(PARIS).date().isoformat()


def loupe(first):
    """{jour de Paris: [questions, euros]} depuis le jour `first`."""
    days = collections.defaultdict(lambda: [0, 0.0])
    before = (dt.date.fromisoformat(first) - dt.timedelta(days=1)).isoformat()
    for path in sorted(glob.glob(f'{JOURNAL}/*.jsonl*')):
        if os.path.basename(path)[:10] < before:
            continue
        with (gzip.open if path.endswith('.gz') else open)(path, 'rt', encoding='utf-8', errors='replace') as f:
            for line in f:
                try:
                    e = json.loads(line)
                    if e.get('type') != 'answer':
                        continue
                    day = paris_day(e.get('t'))
                    cost = float(e.get('cost_eur') or 0)
                except (ValueError, TypeError, AttributeError):
                    continue
                days[day][0] += 1
                days[day][1] += cost
    return days


def collect():
    today = dt.datetime.now(PARIS).date()
    span = [(today - dt.timedelta(days=i)).isoformat() for i in range(DAYS - 1, -1, -1)]
    asked = loupe(span[0])
    visits = json.loads(subprocess.run([sys.executable, STATS, '--json'], capture_output=True, check=True, timeout=300).stdout)
    rows = [{'jour': d, 'messages': asked[d][0] if d in asked else 0, 'cout': round(asked[d][1], 4) if d in asked else 0,
             'visiteurs': visits.get(d, {}).get('visitors', 0), 'vues': visits.get(d, {}).get('views', 0)} for d in span]
    tmp = DATA + '.tmp'
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o640), 'w') as f:
        json.dump({'maj': int(time.time() * 1000), 'jours': rows}, f, separators=(',', ':'))
    shutil.chown(tmp, group=GROUPE)
    os.replace(tmp, DATA)


# --- appareils --------------------------------------------------------------------------------------------------------
def mark(ident):
    return hashlib.sha256(ident.encode()).hexdigest()


@contextlib.contextmanager
def devices():
    """Le registre {empreinte: {code, demande, valide}}, sous verrou, réécrit s'il a changé."""
    with open(DEVICES + '.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            with open(DEVICES) as f:
                reg = json.load(f)
        except FileNotFoundError:
            reg = {}
        old, now = json.dumps(reg), time.time()
        for k in [k for k, v in reg.items() if (not v['valide'] and now - v['demande'] > WAIT) or (v['valide'] and now - v.get('vu', v['valide']) > OUBLI)]:
            del reg[k]
        yield reg
        if json.dumps(reg) != old:
            with open(os.open(DEVICES + '.tmp', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
                json.dump(reg, f)
            os.replace(DEVICES + '.tmp', DEVICES)


def answer(ident):
    """La réponse à un appareil : les totaux s'il est validé, sinon son code (et un nouvel identifiant s'il n'en a pas)."""
    with devices() as reg:
        entry = reg.get(mark(ident)) if IDENT.match(ident or '') else None
        if entry is None:
            waiting = sorted((k for k, v in reg.items() if not v['valide']), key=lambda k: reg[k]['demande'])
            for k in waiting[:max(0, len(waiting) - MAX_WAIT + 1)]:
                del reg[k]
            used = {v['code'] for v in reg.values()}
            code = next(c for c in iter(lambda: f'{secrets.randbelow(10**6):06d}', None) if c not in used)
            ident = secrets.token_urlsafe(32)
            reg[mark(ident)] = {'code': code, 'demande': time.time(), 'valide': None}
            return {'statut': 'attente', 'appareil': ident, 'code': code}
        if not entry['valide']:
            return {'statut': 'attente', 'code': entry['code']}
        if time.time() - entry.get('vu', 0) > 86400:
            entry['vu'] = int(time.time())
    with open(DATA) as f:
        return {'statut': 'ok', **json.load(f)}


class Serveur(http.server.ThreadingHTTPServer):
    """Écoute sur la socket Unix ouverte par systemd (seul nginx peut s'y connecter) : le service n'a aucun accès réseau."""
    address_family = socket.AF_UNIX

    def __init__(self, handler):
        socketserver.BaseServer.__init__(self, "systemd", handler)
        self.socket = socket.socket(fileno=3)


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            code, obj = 200, answer(self.headers.get('X-Appareil') or '')
        except Exception as exc:  # noqa: BLE001 - une panne se dit, sans détail au dehors
            print(f'erreur : {exc!r}', file=sys.stderr, flush=True)
            code, obj = 503, {'statut': 'indisponible'}
        body = json.dumps(obj, separators=(',', ':')).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('action', choices=('collecter', 'servir', 'codes', 'valider', 'revoquer'))
    ap.add_argument('quoi', nargs='?', default='')
    a = ap.parse_args()
    if a.action == 'collecter':
        return collect()
    if a.action == 'servir':
        return Serveur(Handler).serve_forever()
    with devices() as reg:
        if a.action == 'valider':
            found = [v for v in reg.values() if not v['valide'] and v['code'] == re.sub(r'\D', '', a.quoi)]
            if not found:
                sys.exit('Aucun appareil en attente avec ce code (un code vaut 24 h).')
            found[0]['valide'] = time.time()
        if a.action == 'revoquer':
            found = [k for k in reg if len(a.quoi) >= 8 and k.startswith(a.quoi)]
            if not found:
                sys.exit('Aucun appareil de ce nom.')
            for k in found:
                del reg[k]
        for k, v in reg.items():
            when = lambda t: dt.datetime.fromtimestamp(t, PARIS).strftime('%d/%m/%Y %H:%M')
            print(k[:8], f'validé le {when(v["valide"])}, vu le {when(v.get("vu", v["valide"]))}' if v['valide'] else f'en attente, code {v["code"]}, demandé le {when(v["demande"])}')


if __name__ == '__main__':
    main()
