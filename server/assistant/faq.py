"""Saved answers (faq.json, built by scripts/loupe-faq.py): a question that many readers ask is answered from this file,
at once and without calling a model, so it spends no credits. find() matches a first question; fiche.answer() also
asks it about a follow-up that stands alone (« Combien nous a coûté Bruno Le Maire ? » in the middle of a conversation),
never about one that refers to the conversation. An entry matches when, for one of its sets of word groups (match_any),
a word of every group appears in the question."""
import json
import re
import unicodedata
from pathlib import Path

FILE = Path(__file__).with_name('faq.json')
_entries = None


def norm(text: str) -> str:
    s = unicodedata.normalize('NFD', re.sub(r"[’'`]", ' ', str(text or ''))).encode('ascii', 'ignore').decode().lower()
    return ' ' + re.sub(r"[^a-z0-9]+", ' ', s).strip() + ' '


def entries() -> list:
    global _entries
    if _entries is None:
        try:
            _entries = json.loads(FILE.read_text(encoding='utf-8')).get('entries', [])
        except (OSError, ValueError):
            _entries = []
    return _entries


def find(messages: list, strict: bool = False) -> dict | None:
    """The saved answer for this conversation, or None. strict: not one word more than the saved question (a
    follow-up: « quelles aides aux associations sportives » after a question about Chelles is not the national list)."""
    if len([m for m in messages if m.get('role') == 'user']) != 1:
        return None
    q = norm(messages[-1].get('text'))
    for e in entries():
        for groups in e.get('match_any') or [e.get('match', [])]:
            if groups and all(any(norm(w).strip() in q for w in group) for group in groups) \
                    and not _narrower(q, e, groups, messages[-1].get('text'), strict):
                return e
    return None


# Words that change nothing to what is asked
COMMON = set('''quel quelle quels quelles combien comment pourquoi quand dans pour avec sans sont etre etait cela cette
ces ceux celle leur leurs nous vous elle elles plus moins tres tout tous toute toutes depuis entre chaque annee annees
france francais francaise publique publiques public montant total exactement environ vraiment donc alors aussi
recu recus recues donne donnes donner ete fait faire peut peux veux savoir dire bercy etat gouvernement represente represent dernier derniers derniere dernieres ans actuel actuelle actuellement aujourd hui'''.split())


def _narrower(q: str, entry: dict, groups: list, raw: str = '', strict: bool = False) -> bool:
    """True when the question asks about something more precise than the saved answer (« associations financées par
    l'Éducation nationale » is not « les associations les plus subventionnées ») : more than one significant word of
    the question is neither in the saved question nor in the matched word groups, or the question quotes a name."""
    if re.search(r'["«»“”]', str(raw or '')):
        return True
    saved = norm(entry.get('question', ''))
    for year in re.findall(r'\b(?:19|20)\d\d\b', q):   # « … en 2010 »: only when the saved answer is about that year
        if year not in saved and year not in str(entry.get('reply', '')):
            return True
    if _place(q, raw, saved):
        return True
    m = re.search(r' (?:a|au|aux|dans|chez|sur) (?:la |le |les |l )?(\w{4,})\s*$', q)
    if m and m.group(1) not in saved.split() and m.group(1) not in COMMON:
        return True   # « … à Versaille », « … a entrechaux »: a place the lookup did not recognise, still not the national answer
    known = set(saved.split()) | COMMON
    stems = [norm(w).strip() for group in groups for w in group]
    extra = [w for w in q.split() if len(w) >= 4 and not w.isdigit() and w not in known
             and not any(w.startswith(s) or s.startswith(w[:5]) for s in stems if s)
             and not any(k.startswith(w[:5]) for k in known if len(k) >= 6)]
    names = [norm(w).strip() for w in re.findall(r"[^\W\d_][\w-]*", str(raw or ''))[1:] if w[:1].isupper()]
    if any(n and n in extra for n in names):   # a proper name the saved answer does not cover (« Article 1 »)
        return True
    return len(extra) > (0 if strict else 1)


LOCATIVE = r'(?:dans l |dans le |dans la |dans les |en |du |de la |de l |des |au |aux |pour le |pour la |pour l |a |a la )'


def _place(q: str, raw: str, saved: str) -> bool:
    """True when the question names a commune, a département or a region that the saved question does not: « les
    associations les plus subventionnées dans l'Ain », « … à Andolsheim » are not the national list."""
    try:
        from . import intents, places
        commune, how = intents.resolve(raw)
        if how == 'homonymes':
            return True
        if commune and places.norm(commune['nom']) not in saved:
            return True
        names = [d['_n'] for d in places._data.get('deps', {}).values()] + list(places._data.get('regions', {}))
        return any(n and n not in saved and re.search(rf' {LOCATIVE}{re.escape(n)} ', q) for n in names)
    except Exception:  # noqa: BLE001 - without the lookup (static preview), the words alone decide
        return False


def result(entry: dict) -> dict:
    """Same shape as an answer of agent.answer(), marked as saved."""
    return {'reply': entry['reply'], 'sources': entry.get('sources', []), 'searches': [], 'provider': 'faq',
            'label': 'Réponse sourcée automatique', 'saved': entry['id']}
