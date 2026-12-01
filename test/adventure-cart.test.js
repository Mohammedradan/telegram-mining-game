// The rideable cart: a deterministic, server-authoritative flatbed on the gallery rail.
// Everything here is mirror-image of the lift contract — the vehicle is the authoritative
// mover, the rider is pinned to it while it runs, and the ride ping-pongs at the terminals.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');

const RAIL = M.MAP.rail;
const SURFACE = M.SURFACE;
const [ENTRANCE, PLAZA, EAST_END] = RAIL.stops;

const run = (s, ticks, mask = 0) => { for (let i = 0; i < ticks; i++) Sim.step(s, mask); return s; };
const standAt = (s, x, floor) => {
  s.player.x = x - s.player.w / 2;
  s.player.y = floor - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = floor;
};
const centre = (s) => s.player.x + s.player.w / 2;

test('a fresh mine parks the cart at the entrance stop, empty', () => {
  const s = Sim.freshState();
  assert.equal(s.cart.x, RAIL.start);
  assert.equal(s.cart.target, RAIL.start);
  assert.equal(s.cart.direction, 1);
  assert.equal(s.cart.riders, 0);
  assert.deepEqual(RAIL.stops, [ENTRANCE, PLAZA, EAST_END]);
});

test('the cart is a flatbed on the deck line, never a wall', () => {
  // Boarding is flush with the gallery floor — the same contract as the cabin doorway.
  const s = Sim.freshState();
  standAt(s, RAIL.start, SURFACE);
  assert.equal(Sim.onCart(s), true, 'standing on the flatbed at the entrance stop');
  standAt(s, PLAZA, SURFACE);
  assert.equal(Sim.onCart(s), false, 'the parked cart is not at the plaza');
});

test('calling the cart from a far stop sends it there, and it arrives', () => {
  const s = Sim.freshState();
  standAt(s, PLAZA, SURFACE);
  const call = Sim.applyCommand(s, { type: 'cart' });
  assert.equal(call.ok, true);
  assert.equal(call.action, 'call');
  assert.equal(call.target, PLAZA);
  assert.equal(s.cart.x, RAIL.start, 'the cart does not teleport');
  run(s, 600);
  assert.equal(s.cart.x, PLAZA, 'the cart reached the plaza stop');
  assert.equal(s.cart.target, PLAZA);
});

test('riding the cart carries the miner to the next stop, pinned to the flatbed', () => {
  const s = Sim.freshState();
  standAt(s, RAIL.start, SURFACE);
  const call = Sim.applyCommand(s, { type: 'cart' });
  assert.equal(call.ok, true);
  assert.equal(call.action, 'ride');
  assert.equal(call.target, PLAZA);
  assert.equal(s.cart.riders, 1);
  // Holding LEFT early in the ride must not drag the rider off the flatbed.
  for (let i = 0; i < 120; i++) Sim.step(s, Sim.INPUT.LEFT);
  assert.ok(Math.abs(centre(s) - s.cart.x) < 0.5, 'the rider is pinned to the flatbed');
  for (let i = 0; i < 600 && s.cart.x !== s.cart.target; i++) Sim.step(s, 0);
  assert.equal(s.cart.x, PLAZA, 'the cart reached the plaza');
  assert.ok(Math.abs(centre(s) - PLAZA) < 0.5, 'the miner rode with the flatbed');
  assert.ok(Math.abs(s.player.y + s.player.h - SURFACE) < 1.5, 'and stayed on the deck');
  assert.ok(s.lastEvents.some((e) => e.type === 'cart_arrive'), 'the arrival is announced');
});

test('the ride ping-pongs at the terminals instead of running off the rail', () => {
  const s = Sim.freshState();
  standAt(s, EAST_END, SURFACE);
  s.cart.x = EAST_END;
  s.cart.target = EAST_END;
  s.cart.direction = 1;   // ran east as far as the rail goes
  const call = Sim.applyCommand(s, { type: 'cart' });
  assert.equal(call.ok, true);
  assert.equal(call.action, 'ride');
  assert.equal(call.target, PLAZA, 'at the east terminal the cart reverses');
  assert.equal(s.cart.direction, -1);
  run(s, 600);
  assert.equal(s.cart.x, PLAZA);
});

test('a mid-ride call can never reroute the cart', () => {
  const s = Sim.freshState();
  standAt(s, RAIL.start, SURFACE);
  Sim.applyCommand(s, { type: 'cart' });   // rides toward the plaza
  run(s, 30);
  const again = Sim.applyCommand(s, { type: 'cart' });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'no-target');
  assert.equal(s.cart.target, PLAZA, 'the target is unchanged');
});

test('calling from nowhere near a stop is a clean rejection', () => {
  const s = Sim.freshState();
  standAt(s, 800, SURFACE);   // on the deck, but not at any of the three stops
  assert.deepEqual(Sim.applyCommand(s, { type: 'cart' }), { ok: false, reason: 'no-stop' });
  standAt(s, PLAZA, 500);     // mid-air over a stop is not a stop either
  assert.deepEqual(Sim.applyCommand(s, { type: 'cart' }), { ok: false, reason: 'no-stop' });
});

test('a parked cart beside the stop does not count as boarded', () => {
  const s = Sim.freshState();
  standAt(s, RAIL.start + 48, SURFACE);   // within the stop window, beyond the flatbed
  const call = Sim.applyCommand(s, { type: 'cart' });
  assert.equal(call.ok, false);
  assert.equal(call.reason, 'already-here');
});

test('cart state survives the snapshot round trip', () => {
  const s = Sim.freshState();
  s.cart.x = PLAZA;
  s.cart.target = PLAZA;
  s.cart.direction = -1;
  const snap = Sim.snapshotOf(s);
  assert.equal(snap.cart.x, PLAZA);
  assert.equal(snap.cart.direction, -1);
  assert.equal(snap.cart.riders, undefined, 'riders are not persisted');
  const restored = Sim.hydrate(snap);
  assert.equal(restored.cart.x, PLAZA);
  assert.equal(restored.cart.target, PLAZA);
  assert.equal(restored.cart.direction, -1);
  assert.equal(restored.cart.riders, 0);
});

test('a mid-ride save re-parks at the nearest stop on hydrate', () => {
  const s = Sim.freshState();
  const snap = Sim.snapshotOf(s);
  snap.cart = { x: PLAZA - 5, target: EAST_END, direction: 1 };   // as if saved mid-ride
  const restored = Sim.hydrate(snap);
  assert.ok(RAIL.stops.includes(restored.cart.x), 'the cart re-parks at a real stop');
  assert.equal(restored.cart.x, PLAZA, 'snapped to the nearest stop');
  assert.equal(restored.cart.target, PLAZA);
  assert.equal(restored.cart.riders, 0, 'no phantom rider survives a reload');
});

test('a pre-rail save hydrates with a parked cart, not a broken one', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  delete snap.cart;   // a save written before the cart existed
  const restored = Sim.hydrate(snap);
  assert.equal(restored.cart.x, RAIL.start);
  assert.equal(restored.cart.target, RAIL.start);
  assert.equal(restored.cart.riders, 0);
});

test('a forged cart position is snapped to a stop on hydrate', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  snap.cart = { x: 999999, target: 999999, direction: 7 };
  const restored = Sim.hydrate(snap);
  assert.equal(restored.cart.x, EAST_END);
  assert.equal(restored.cart.direction, 1, 'a direction outside {1,-1} falls back to east');
});
