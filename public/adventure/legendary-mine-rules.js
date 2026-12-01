/* Legendary Mine rules are the shared deterministic adventure engine with the endgame map. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./stone-mine-rules'), require('../platform-rules'), require('./legendary-mine-map'));
  else root.LegendaryMineRules = factory(root.StoneMineRules, root.PlatformRules, root.LegendaryMineMap);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (StoneRules, PlatformRules, LegendaryMineMap) {
  'use strict';
  if (!StoneRules || typeof StoneRules.create !== 'function') throw new Error('StoneMineRules is required');
  if (!PlatformRules || !LegendaryMineMap) throw new Error('Legendary Mine dependencies are required');
  return StoneRules.create(PlatformRules, LegendaryMineMap);
});
