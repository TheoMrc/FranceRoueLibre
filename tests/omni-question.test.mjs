import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// omni-search.js is a browser script: it is run here with a bare window to reach FRLOmni.isQuestion.
const window = {};
const context = vm.createContext({
  window, console, URL, URLSearchParams, setTimeout, clearTimeout, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  location: { href: 'http://localhost/index.html' },
  document: { currentScript: { src: 'http://localhost/omni-search.js' }, addEventListener() {}, querySelectorAll: () => [], createElement: () => ({}), head: { appendChild() {} }, readyState: 'complete' },
});
vm.runInContext(fs.readFileSync('dist/omni-search.js', 'utf8'), context);
const { isQuestion } = window.FRLOmni;

test('omni-search : ce qui est une question pour la Loupe', () => {
  for (const q of [
    "combien coute l'audivisuel publique", 'combien coute gabriel attal', 'combien coute ratenon jean hugues',
    'cantine du senat combien coute', 'gerard larcher coute combien', 'pourquoi la dette augmente',
    'Combien a coûté le fauteuil de Gérard Larcher ?', 'quel est le budget de Lyon', 'la dette de Lyon augmente ?',
  ]) assert.ok(isQuestion(q), `${q} devrait aller à la Loupe`);
});

test('omni-search : ce qui reste une recherche de dépenses', () => {
  for (const q of ['piscine', 'frais de mandat ratenon', 'cantine du senat', 'jean hugues', 'terrain de pétanque', 'combien', 'combien coute', 'Levallois-Perret']) {
    assert.ok(!isQuestion(q), `${q} devrait rester une recherche`);
  }
});
