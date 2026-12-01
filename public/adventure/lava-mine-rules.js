/* Lava Mine adapter: deterministic shared mine rules with the Lava Mine map and hazard config. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./stone-mine-rules'));
  else root.LavaMineRules = factory(root.StoneMineRules);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (StoneRules) {
  'use strict';
  if (!StoneRules || typeof StoneRules.create !== 'function') throw new Error('StoneMineRules.create is required');
  const PlatformRules = (typeof module === 'object' && module.exports)
    ? require('../platform-rules')
    : (typeof globalThis !== 'undefined' ? globalThis.PlatformRules : null);
  const MapModule = (typeof module === 'object' && module.exports)
    ? require('./lava-mine-map')
    : (typeof globalThis !== 'undefined' ? globalThis.LavaMineMap : null);
  if (!PlatformRules || !MapModule) throw new Error('LavaMineMap and PlatformRules are required');
  return StoneRules.create(PlatformRules, MapModule);
});
