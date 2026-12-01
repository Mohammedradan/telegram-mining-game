/* Browser adapter for the shared deterministic mine rules: the Gold Mine uses the same
 * simulation kernel, with its own map data and TUNING. The server builds the same rules
 * instance directly from StoneMineRules.create().
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./stone-mine-rules'),
      require('../platform-rules'),
      require('./gold-mine-map'),
    );
  } else {
    root.GoldMineRules = factory(root.StoneMineRules, root.PlatformRules, root.GoldMineMap);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createGoldMineRules(sharedRules, platformRules, mapModule) {
  'use strict';

  if (!sharedRules || typeof sharedRules.create !== 'function') {
    throw new Error('GoldMineRules requires the shared mine rules factory');
  }
  if (!platformRules || !mapModule) {
    throw new Error('GoldMineRules requires PlatformRules and GoldMineMap');
  }
  return sharedRules.create(platformRules, mapModule);
});
