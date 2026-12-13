/*
 * Tests for the gearbox and Test drive physics (js/drivetrain.js).
 * Run with: npm test   (or: node --test)
 *
 * Each test drives a car from the garage for a few simulated seconds, 60 steps
 * a second like the page does, and checks what the engine sound would do.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Drive = require('../js/drivetrain.js');

// cars.js is written for the browser (window.ELECTRICSOUND_CARS), so load it with a fake window.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/cars.js'), 'utf8'), sandbox);
const CARS = sandbox.window.ELECTRICSOUND_CARS;
const car = (id) => CARS.find((c) => c.id === id);
const ENGINES = CARS.filter((c) => c.drive.box !== 'ev');
const EVS = CARS.filter((c) => c.drive.box === 'ev');

const DT = 1 / 60;

// Same small deterministic random numbers as the GPS tests, for the idle wobble.
function rng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function newState(c) {
  const s = { car: c, v: 0, acc: 0, thrIn: 0, brake: 0, gasHeld: false, brakeHeld: false, revHeld: false,
    rpm: 0, thrOut: 0, label: '–', wobble: 0, startT: -10 }; // started 10 s ago: past the starter crank
  Drive.reset(s);
  return s;
}

// Run `seconds` of driving. control(t, state) sets the pedals or speed each step.
// usePhysics: move the car with the Test drive physics (otherwise control sets state.v).
function drive(s, seconds, control, { usePhysics = true, t0 = 0 } = {}) {
  const random = rng(7), pops = [], samples = [];
  const post = (m) => pops.push(m);
  for (let t = t0; t < t0 + seconds; t += DT) {
    control(t, s);
    if (usePhysics) Drive.testPhysics(s, DT);
    const out = Drive.step(s, DT, t, post, random);
    samples.push({ t, v: s.v, gear: s.gear, label: s.label, rpm: s.rpm, out: out.rpm, cut: out.cut });
  }
  return { samples, pops, end: t0 + seconds };
}

// Gear changes in a run: [{ t, from, to }]
function shifts(samples) {
  const out = [];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].gear !== samples[i - 1].gear) out.push({ t: samples[i].t, from: samples[i - 1].gear, to: samples[i].gear });
  }
  return out;
}

test('full throttle from a stop: upshifts only, at least 0.25 s apart, revs never pass the redline', () => {
  for (const c of ENGINES) {
    const s = newState(c);
    const { samples } = drive(s, 20, (t, st) => { st.gasHeld = true; });
    const sh = shifts(samples);
    assert.ok(sh.length >= 3, `${c.id}: only ${sh.length} upshifts in 20 s`);
    for (const x of sh) assert.equal(x.to, x.from + 1, `${c.id}: ${x.from + 1}->${x.to + 1} at ${x.t.toFixed(2)} s under full throttle`);
    for (let i = 1; i < sh.length; i++) {
      assert.ok(sh[i].t - sh[i - 1].t >= 0.25, `${c.id}: shifts ${(sh[i].t - sh[i - 1].t).toFixed(2)} s apart`);
    }
    const peak = Math.max(...samples.map((x) => x.out));
    assert.ok(peak <= c.drive.redline + 1, `${c.id}: ${Math.round(peak)} rpm is past the ${c.drive.redline} redline`);
  }
});

test('steady cruising never hunts between gears', () => {
  for (const c of ENGINES) {
    const top = c.drive.gears[c.drive.gears.length - 1];
    for (const kmh of [30, 50, 80, 110]) {
      if (kmh > top * 0.9) continue;
      for (const thr of [0.15, 0.3, 0.5]) {
        const s = newState(c);
        // Hold the speed and throttle, like a cruise on a flat road.
        const { samples } = drive(s, 20, (t, st) => { st.v = kmh / 3.6; st.thrIn = thr; }, { usePhysics: false });
        const settled = shifts(samples.filter((x) => x.t > 5));
        assert.equal(settled.length, 0,
          `${c.id} at ${kmh} km/h, throttle ${thr}: shifted ${settled.map((x) => `${x.from + 1}->${x.to + 1}`).join(', ')} after settling`);
      }
    }
  }
});

test('lifting off holds the gear for engine braking instead of upshifting', () => {
  for (const c of ENGINES) {
    const s = newState(c);
    // Accelerate until third gear, then coast with the throttle closed.
    let lifted = null;
    const { samples } = drive(s, 30, (t, st) => {
      if (lifted === null && st.gear >= 2) lifted = t;
      st.gasHeld = lifted === null;
    });
    assert.ok(lifted !== null, `${c.id}: reached third gear`);
    const coasting = samples.filter((x) => x.t > lifted + 0.5 && x.v > 3);
    const up = shifts(coasting).filter((x) => x.to > x.from);
    assert.equal(up.length, 0, `${c.id}: upshifted while coasting (${up.map((x) => `${x.from + 1}->${x.to + 1}`).join(', ')})`);
  }
});

test('braking to a stop comes back to first gear and the car never rolls backwards', () => {
  for (const c of ENGINES.concat(EVS)) {
    const s = newState(c);
    const run = drive(s, 8, (t, st) => { st.gasHeld = true; });
    const stop = drive(s, 12, (t, st) => { st.gasHeld = false; st.brakeHeld = true; }, { t0: run.end });
    assert.ok(Math.min(...stop.samples.map((x) => x.v)) >= 0, `${c.id}: speed went negative`);
    const last = stop.samples[stop.samples.length - 1];
    assert.equal(last.v, 0, `${c.id}: stopped`);
    assert.equal(last.label, c.drive.box === 'ev' ? 'P' : '1', `${c.id}: label at a stop`);
  }
});

test('revving in neutral: engines bounce off the limiter, EVs stop at 30% with no pops', () => {
  for (const c of CARS) {
    const s = newState(c);
    const { samples, pops } = drive(s, 4, (t, st) => { st.revHeld = true; });
    const peak = Math.max(...samples.map((x) => x.rpm));
    if (c.drive.box === 'ev') {
      assert.ok(peak <= c.drive.redline * 0.3 + 1, `${c.id}: ${Math.round(peak)} rpm`);
      assert.equal(pops.length, 0, `${c.id}: no exhaust pops from an EV`);
      assert.equal(samples[samples.length - 1].label, 'P');
    } else {
      assert.ok(peak <= c.drive.redline + 1, `${c.id}: ${Math.round(peak)} rpm past the redline`);
      assert.ok(peak > c.drive.redline * 0.85, `${c.id}: only reached ${Math.round(peak)} rpm`);
      assert.ok(pops.length >= 2, `${c.id}: ${pops.length} limiter pops in 4 s`);
      assert.ok(samples.some((x) => x.cut), `${c.id}: the limiter cuts the sound`);
      assert.equal(samples[samples.length - 1].label, 'N');
    }
  }
});

test('letting go of rev drops back to idle and back into gear', () => {
  const c = car('gt3'), s = newState(c);
  const rev = drive(s, 2, (t, st) => { st.revHeld = true; });
  const rest = drive(s, 6, (t, st) => { st.revHeld = false; }, { t0: rev.end });
  const last = rest.samples[rest.samples.length - 1];
  assert.equal(last.label, '1');
  assert.ok(Math.abs(last.out - c.drive.idle) < c.drive.idle * 0.05, `idle is ${Math.round(last.out)} rpm`);
});

test('electric cars: P when stopped, D when moving, revs follow speed', () => {
  for (const c of EVS) {
    const s = newState(c);
    const half = c.drive.gears[0] / 2; // km/h at half the motor's max rpm
    const { samples } = drive(s, 5, (t, st) => { st.v = (t < 1 ? 0 : half) / 3.6; st.thrIn = 0.4; }, { usePhysics: false });
    assert.equal(samples.find((x) => x.t > 0.5).label, 'P', `${c.id} stopped`);
    const last = samples[samples.length - 1];
    assert.equal(last.label, 'D', `${c.id} moving`);
    assert.ok(Math.abs(last.rpm - c.drive.redline / 2) < c.drive.redline * 0.01, `${c.id}: ${Math.round(last.rpm)} rpm at half speed`);
  }
});

test('starting the engine cranks at 150 to 310 rpm, then settles at idle', () => {
  for (const c of ENGINES) {
    const s = newState(c);
    s.startT = 0;
    const { samples } = drive(s, 3, () => {}, { usePhysics: false });
    const crank = samples.filter((x) => x.t < 0.4).map((x) => x.out);
    assert.ok(Math.min(...crank) >= 140 && Math.max(...crank) <= 330, `${c.id}: crank ${Math.round(Math.min(...crank))}–${Math.round(Math.max(...crank))} rpm`);
    const last = samples[samples.length - 1];
    assert.ok(Math.abs(last.out - c.drive.idle) < c.drive.idle * 0.05, `${c.id}: idles at ${Math.round(last.out)} rpm`);
  }
});

test('dual-clutch upshifts at full throttle make a pop; a manual does not', () => {
  const run = (id) => drive(newState(car(id)), 10, (t, st) => { st.gasHeld = true; });
  assert.ok(run('gt3').pops.length >= 2, 'GT3 (dual clutch) pops on upshifts');
  assert.equal(run('hellcat').pops.length, 0, 'Hellcat (manual) has no shift pops');
});

test('going faster than top gear allows (GPS speed) holds the redline and pulses the limiter', () => {
  for (const c of ENGINES) {
    const s = newState(c);
    const tooFast = c.drive.gears[c.drive.gears.length - 1] * 1.1; // km/h past top gear at the redline
    const { samples } = drive(s, 6, (t, st) => { st.v = tooFast / 3.6; st.thrIn = 1; }, { usePhysics: false });
    const late = samples.filter((x) => x.t > 4);
    assert.equal(late[late.length - 1].gear, c.drive.gears.length - 1, `${c.id}: in top gear`);
    assert.ok(Math.max(...late.map((x) => x.out)) <= c.drive.redline + 1, `${c.id}: revs held at the redline`);
    assert.ok(late.some((x) => x.cut) && late.some((x) => !x.cut), `${c.id}: the limiter cuts on and off`);
  }
});
