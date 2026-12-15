/*
 * Tests for the engine synthesizer (js/engine-dsp.js).
 * Run with: npm test   (or: node --test)
 *
 * The synthesizer is the same object the page runs inside an AudioWorklet: it
 * takes messages ({ car, rpm, thr, on, volume, pop }) and fills sample buffers.
 * These tests send it messages, render a second or so of sound for every car in
 * the garage, and measure what a listener would notice: is it silent, broken
 * (NaN), clipping, at the right pitch, balanced against the other cars?
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const EngineDSP = require('../js/engine-dsp.js');

// cars.js is written for the browser (window.ELECTRICSOUND_CARS), so load it with a fake window.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/cars.js'), 'utf8'), sandbox);
const CARS = sandbox.window.ELECTRICSOUND_CARS;
const ENGINES = CARS.filter((c) => c.sound.type !== 'ev');
const EVS = CARS.filter((c) => c.sound.type === 'ev');

const SR = 48000;    // most phones and laptops run audio at 48 kHz (some at 44.1 kHz)
const BLOCK = 128;   // an AudioWorklet renders 128 samples at a time
const SETTLE = 0.3;  // seconds to skip before measuring, while filters and smoothing settle

// A synthesizer that is already running `car` at steady revs and throttle.
function running(car, { rpm, thr, volume = 1, sr = SR }) {
  const dsp = new EngineDSP(sr);
  dsp.message({ car: car.sound, volume, on: true, rpm, thr, snap: true }); // snap: jump straight to rpm/thr
  return dsp;
}

// Render `seconds` of sound; returns the left and right channels.
function render(dsp, seconds) {
  const n = Math.round((seconds * dsp.sr) / BLOCK) * BLOCK;
  const left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n; i += BLOCK) dsp.render(left.subarray(i, i + BLOCK), right.subarray(i, i + BLOCK), BLOCK);
  return { left, right };
}

// Mono mix, skipping the first SETTLE seconds.
function settled(dsp, seconds) {
  const { left, right } = render(dsp, seconds);
  const from = Math.round(SETTLE * dsp.sr), out = new Float64Array(left.length - from);
  for (let i = 0; i < out.length; i++) out[i] = (left[i + from] + right[i + from]) / 2;
  return out;
}

const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

// How much of frequency f is in the signal (the Goertzel algorithm: one bin of a Fourier transform).
function power(x, f, sr = SR) {
  const c = 2 * Math.cos((2 * Math.PI * f) / sr);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}
// The strongest frequency between lo and hi, searched in 1% steps.
function strongest(x, lo, hi) {
  let best = -1, at = lo;
  for (let f = lo; f <= hi; f *= 1.01) { const p = power(x, f); if (p > best) { best = p; at = f; } }
  return at;
}

test('every car makes real numbers between -1 and 1, from idle to past the redline', () => {
  for (const sr of [44100, 48000]) {
    for (const car of CARS) {
      const red = car.drive.redline;
      const points = [['idle', car.drive.idle, 0], ['mid revs', red * 0.6, 1], ['redline', red, 1], ['past redline', red * 1.05, 1], ['closed throttle', red * 0.7, 0]];
      for (const [name, rpm, thr] of points) {
        const { left, right } = render(running(car, { rpm, thr, sr }), 0.5);
        for (const ch of [left, right]) {
          assert.ok(ch.every(Number.isFinite), `${car.id} at ${name}, ${sr} Hz: every sample is a number (no NaN or Infinity)`);
          assert.ok(peak(ch) <= 1, `${car.id} at ${name}, ${sr} Hz: never beyond ±1 (got ${peak(ch).toFixed(3)})`);
        }
      }
    }
  }
});

test('engines are pitched at their firing frequency: rpm / 120 × cylinders', () => {
  // A four-stroke cylinder fires once every two turns of the crank, so per second
  // the engine fires (rpm / 60 / 2) × cylinders times. That is the note you hear.
  for (const car of ENGINES) {
    const cylinders = car.sound.offsets.length;
    for (const share of [0.3, 0.6]) {
      const rpm = car.drive.redline * share, fire = (rpm / 120) * cylinders;
      const x = settled(running(car, { rpm, thr: 1 }), 1);
      const got = strongest(x, fire * 0.75, fire * 1.33);
      assert.ok(Math.abs(got / fire - 1) < 0.03, `${car.id} (${cylinders} cyl) at ${Math.round(rpm)} rpm: loudest note ${got.toFixed(0)} Hz, expected ${fire.toFixed(0)} Hz`);
    }
  }
});

test('EV whine follows the motor: f0 + span × (rpm / redline) ^ curve', () => {
  assert.ok(EVS.length > 0, 'the garage has at least one EV');
  for (const car of EVS) {
    const s = car.sound;
    let last = 0;
    for (const share of [0.25, 0.5, 0.9]) {
      const want = s.f0 + s.span * Math.pow(share, s.curve);
      const x = settled(running(car, { rpm: s.redline * share, thr: 0.6 }), 1);
      const got = strongest(x, want * 0.7, want * 1.4);
      assert.ok(Math.abs(got / want - 1) < 0.03, `${car.id} at ${share * 100}% motor speed: whine at ${got.toFixed(0)} Hz, expected ${want.toFixed(0)} Hz`);
      assert.ok(got > last, `${car.id}: the whine rises with speed`);
      last = got;
    }
  }
});

test('calibration keeps the garage balanced: no engine is much louder than another', () => {
  // setCar() measures each engine at 60% of its redline and full throttle and scales it
  // to the same level, so switching cars doesn't blast or whisper.
  const levels = ENGINES.map((car) => ({ id: car.id, level: rms(settled(running(car, { rpm: car.drive.redline * 0.6, thr: 1 }), 1)) }));
  const loud = levels.reduce((a, b) => (b.level > a.level ? b : a));
  const quiet = levels.reduce((a, b) => (b.level < a.level ? b : a));
  assert.ok(quiet.level > 0.15, `every engine is clearly audible (quietest: ${quiet.id} at ${quiet.level.toFixed(3)})`);
  assert.ok(loud.level / quiet.level < 1.75, `loudest (${loud.id} ${loud.level.toFixed(3)}) is within 1.75× of quietest (${quiet.id} ${quiet.level.toFixed(3)})`);
});

test('closed throttle is much quieter than full throttle at the same revs', () => {
  for (const car of CARS) {
    const rpm = car.drive.redline * 0.7;
    const full = rms(settled(running(car, { rpm, thr: 1 }), 0.8));
    const closed = rms(settled(running(car, { rpm, thr: 0 }), 0.8));
    assert.ok(full > closed * 3, `${car.id}: full throttle ${full.toFixed(3)} vs closed ${closed.toFixed(3)}`);
  }
});

test('the same messages always give the same samples, and volume scales them', () => {
  // The synthesizer's noise comes from its own seeded random numbers, so a run can be repeated exactly.
  for (const car of [CARS.find((c) => c.id === 'gt3'), EVS[0]]) {
    const opts = { rpm: car.drive.redline * 0.5, thr: 0.8 };
    const a = render(running(car, opts), 0.3).left;
    const b = render(running(car, opts), 0.3).left;
    assert.deepEqual(a, b, `${car.id}: identical runs give identical samples`);
    const half = render(running(car, { ...opts, volume: 0.5 }), 0.3).left;
    assert.ok(half.every((v, i) => Math.abs(v - a[i] / 2) < 1e-6), `${car.id}: volume 0.5 halves every sample`);
  }
});

test('before a car is chosen the output is silent', () => {
  const dsp = new EngineDSP(SR);
  dsp.message({ on: true, rpm: 3000, thr: 1 });
  const { left, right } = render(dsp, 0.1);
  assert.ok(left.every((v) => v === 0) && right.every((v) => v === 0));
});

test('Stop engine fades out instead of cutting, then is exactly silent', () => {
  for (const car of CARS) {
    const dsp = running(car, { rpm: car.drive.idle || car.drive.redline * 0.1, thr: 0.5 });
    render(dsp, 0.5);
    dsp.message({ on: false, thr: 0 });
    const tail = render(dsp, 1.5).left;
    const first10ms = tail.subarray(0, SR / 100);
    assert.ok(peak(first10ms) > 0, `${car.id}: still sounding just after stop (a fade, not a click)`);
    assert.ok(tail.subarray(tail.length - SR / 2).every((v) => v === 0), `${car.id}: completely silent a second later`);
    assert.equal(dsp.level, 0, `${car.id}: output level is back to 0`);
  }
});

test('a gearshift or limiter pop is a burst you can hear', () => {
  for (const car of ENGINES) {
    const rpm = car.drive.redline * 0.5;
    const plain = running(car, { rpm, thr: 0 }), popped = running(car, { rpm, thr: 0 });
    render(plain, 0.4); render(popped, 0.4);
    popped.message({ pop: 0.9 });
    const without = rms(render(plain, 0.05).left), withPop = rms(render(popped, 0.05).left);
    assert.ok(withPop > without * 1.3, `${car.id}: pop ${withPop.toFixed(3)} vs none ${without.toFixed(3)}`);
  }
});

test('swapping cars while the engine runs stays clean', () => {
  // the page sends { car } mid-drive when you tap another card in the garage
  const dsp = running(CARS[0], { rpm: 4000, thr: 0.7 });
  for (const car of [...CARS, CARS[0]]) {
    dsp.message({ car: car.sound, rpm: car.drive.redline * 0.5 });
    const { left, right } = render(dsp, 0.15);
    assert.ok(left.every(Number.isFinite) && right.every(Number.isFinite), `${car.id}: finite after the swap`);
    assert.ok(peak(left) <= 1 && peak(right) <= 1, `${car.id}: within ±1 after the swap`);
    assert.ok(rms(left) > 0.01, `${car.id}: still making sound after the swap`);
  }
});
