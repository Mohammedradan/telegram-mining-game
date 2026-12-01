/* Crystal Mine adapter: instantiate the shared deterministic mine simulation with crystal data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./stone-mine-rules'));
  else root.CrystalMineRules = factory(root.StoneMineRules);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (StoneRules) {
  'use strict';
  if (!StoneRules || typeof StoneRules.create !== 'function') throw new Error('StoneMineRules.create is required');
  const PlatformRules = (typeof module === 'object' && module.exports)
    ? require('../platform-rules')
    : (typeof globalThis !== 'undefined' ? globalThis.PlatformRules : null);
  const MapModule = (typeof module === 'object' && module.exports)
    ? require('./crystal-mine-map')
    : (typeof globalThis !== 'undefined' ? globalThis.CrystalMineMap : null);
  if (!PlatformRules || !MapModule) throw new Error('CrystalMineMap and PlatformRules are required');
  return StoneRules.create(PlatformRules, MapModule);
});
