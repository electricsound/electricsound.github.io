/*
 * Tests for the GPS throttle estimate (Drive.gpsStep in js/drivetrain.js).
 * Run with: npm test   (or: node --test)
 *
 * In GPS drive there are no pedals: gpsStep looks at the speed and acceleration
 * the GPS filter reports and decides how hard a real engine would be working.
 * Each test holds the filter's estimate steady for a while, 60 steps a second
 * like the page does, and checks where the speed and throttle settle.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Drive = require('../js/drivetrain.js');

const DT = 1 / 60;
const MPH = 0.44704; // metres per second in one mph

function newState(v, thrIn) {
  return { v: v || 0, acc: 0, thrIn: thrIn || 0, brake: 0 };
}

// Feed the same estimate for `seconds`; returns the state and the throttle after every step.
function hold(state, est, seconds) {
  const thr = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    Drive.gpsStep(state, est, DT);
    thr.push(state.thrIn);
  }
  return { state, thr };
}

test('parked: speed snaps to exactly 0 and the throttle closes', () => {
  const { state } = hold(newState(3, 0.4), { v: 0, a: 0 }, 2);
  assert.equal(state.v, 0, 'the speedometer should read 0, not 0.0001');
  assert.ok(state.thrIn < 0.001, `throttle ${state.thrIn.toFixed(4)} while parked`);
});

test('speed follows the GPS estimate smoothly, without overshooting it', () => {
  const state = newState(0);
  let prev = 0;
  for (let i = 0; i < 60; i++) {
    Drive.gpsStep(state, { v: 20, a: 0 }, DT);
    assert.ok(state.v >= prev && state.v <= 20, `speed jumped to ${state.v.toFixed(2)} at step ${i}`);
    prev = state.v;
  }
  assert.ok(state.v > 19.5, `after 1 s the speed is only ${state.v.toFixed(2)} of 20 m/s`);
});

test('hard acceleration gives (almost) full throttle', () => {
  const { state } = hold(newState(15, 0), { v: 15, a: 4 }, 1);
  assert.ok(state.thrIn > 0.95, `throttle only ${state.thrIn.toFixed(2)} at 4 m/s²`);
});

test('braking or lifting off closes the throttle', () => {
  for (const a of [-0.5, -3, -8]) {
    const { state } = hold(newState(25, 0.8), { v: 25, a: a }, 1);
    assert.ok(state.thrIn < 0.01, `throttle ${state.thrIn.toFixed(3)} while slowing at ${a} m/s²`);
  }
});

test('steady cruising: a light throttle that grows with speed', () => {
  const at = (mph) => hold(newState(mph * MPH, 0), { v: mph * MPH, a: 0 }, 2).state.thrIn;
  const town = at(30), highway = at(70);
  assert.ok(town > 0.08 && town < 0.2, `30 mph cruise throttle ${town.toFixed(2)}`);
  assert.ok(highway > 0.2 && highway < 0.45, `70 mph cruise throttle ${highway.toFixed(2)}`);
  assert.ok(highway > town + 0.1, 'holding 70 mph should take noticeably more than 30 mph (air drag)');
});

test('crawling below walking pace counts as stopped', () => {
  const { state } = hold(newState(0.3, 0.3), { v: 0.3, a: 0.5 }, 1);
  assert.ok(state.thrIn < 0.01, `throttle ${state.thrIn.toFixed(3)} at 0.3 m/s`);
});

test('the throttle never jumps: it moves at most ~11% of the way per 1/60 s step', () => {
  const state = newState(20, 0);
  let prev = 0;
  for (const a of [5, 5, 5, -5, -5, 5]) {
    for (let i = 0; i < 20; i++) {
      Drive.gpsStep(state, { v: 20, a: a }, DT);
      assert.ok(Math.abs(state.thrIn - prev) < 0.11, `throttle jumped from ${prev.toFixed(2)} to ${state.thrIn.toFixed(2)}`);
      prev = state.thrIn;
    }
  }
});

test('the throttle always stays between 0 and 1, and the brake pedal stays up', () => {
  const state = newState(0);
  const cases = [{ v: 90, a: 50 }, { v: 90, a: -50 }, { v: 5, a: 0.2 }, { v: 0, a: 9 }, { v: 60, a: 0 }];
  for (const est of cases) {
    const { thr } = hold(state, est, 1);
    for (const x of thr) assert.ok(x >= 0 && x <= 1, `throttle ${x} for ${JSON.stringify(est)}`);
    assert.equal(state.brake, 0);
    assert.equal(state.acc, est.a, 'acc should be the GPS acceleration, for the gearbox');
  }
});
