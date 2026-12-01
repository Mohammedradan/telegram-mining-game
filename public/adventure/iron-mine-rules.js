/* Browser adapter for the shared deterministic mine rules: the Iron Mine uses the same
 * simulation kernel, with its own map data and TUNING. The server builds the same rules
 * instance directly from StoneMineRules.create().
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./stone-mine-rules'),
      require('../platform-rules'),
      require('./iron-mine-map'),
    );
  } else {
    root.IronMineRules = factory(root.StoneMineRules, root.PlatformRules, root.IronMineMap);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createIronMineRules(sharedRules, platformRules, mapModule) {
  'use strict';

  if (!sharedRules || typeof sharedRules.create !== 'function') {
    throw new Error('IronMineRules requires the shared mine rules factory');
  }
  if (!platformRules || !mapModule) {
    throw new Error('IronMineRules requires PlatformRules and IronMineMap');
  }
  return sharedRules.create(platformRules, mapModule);
});
