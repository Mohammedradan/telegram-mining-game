'use strict';
// The adventure sheets are markup + CSS written by hand, and a modifier class that is
// typed into index.html but never given a rule fails *silently*: the element simply falls
// back to its base style. That is how seven classes shipped unstyled — the amber/blue CTA
// shades, the green durability gauge, the gold crew badge, the jump button, the control
// sheet's action row and its energy grade. Each one looked "almost right", which is exactly
// why nobody noticed: the buttons next to them were coloured.
//
// This test refuses any `adv-*` modifier used in the page without a matching CSS rule.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
// Every stylesheet the page loads, so a class styled in game-showcase.css or
// mine-expedition.css counts too — the point is "is this name written anywhere", not
// "which file owns it".
const cssDir = path.join(root, 'public');
const css = fs.readdirSync(cssDir)
  .filter((f) => f.endsWith('.css'))
  .map((f) => fs.readFileSync(path.join(cssDir, f), 'utf8'))
  .concat(fs.readdirSync(path.join(cssDir, 'adventure'))
    .filter((f) => f.endsWith('.css'))
    .map((f) => fs.readFileSync(path.join(cssDir, 'adventure', f), 'utf8')))
  .join('\n');

// Every class the adventure markup asks for, as `base` + optional `base--modifier`.
const used = new Set();
for (const m of html.matchAll(/class="([^"]*)"/g)) {
  for (const token of m[1].split(/\s+/)) {
    if (/^adv-[a-z0-9-]+$/.test(token)) used.add(token);
  }
}

test('every adv-* class in the page is styled somewhere', () => {
  assert.ok(used.size > 60, `the adventure markup uses its classes (${used.size})`);
  // A class counts as styled when the modifier itself appears in a selector. Base classes
  // are allowed to be listed as part of a compound (.adv-cta.is-on) — the regex is loose on
  // purpose: it proves the author wrote the name, not that the rule is pretty.
  const missing = [...used].filter((token) => !new RegExp('\\.' + token.replace(/-/g, '\\-') + '(?![a-z0-9-])').test(css));
  assert.deepEqual(missing, [], `classes with no CSS rule render as unstyled defaults:\n  ${missing.join('\n  ')}`);
});

test('the modifier families that were broken are really covered', () => {
  // Named explicitly so a broad rewrite of the CSS cannot quietly drop them again.
  // Classes the sheets really use; each of these shipped once without a rule.
  const inUse = ['adv-cta--amber', 'adv-cta--blue', 'adv-cta--green', 'adv-cta--gold',
    'adv-bar--green', 'adv-badge--gold', 'adv-badge--alert', 'adv-setting-btn', 'adv-cta-label',
    'adv-action--jump', 'adv-action--dig', 'adv-action--act', 'adv-ctrl-actions',
    'adv-ctrl-stat--power', 'adv-sheet-back', 'adv-repair-hero', 'adv-parts-row', 'adv-part-pill',
    'adv-silo-cap'];
  for (const cls of inUse) {
    assert.ok(used.has(cls), `the page still uses ${cls}`);
    assert.match(css, new RegExp('\\.' + cls.replace(/-/g, '\\-') + '(?![a-z0-9-])'), `${cls} has a rule`);
  }
  // `adv-bar--silo` is the opposite case: it has a rule but no markup asks for it any more
  // (the warehouse gauge moved to --green). Left as a canary so a future cleanup that wires
  // it back up is noticed; it is not required to be used today.
  assert.ok(css.includes('.adv-bar--silo'), 'the silo shade stays defined for any caller that returns');
});
