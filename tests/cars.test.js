/*
 * Tests for the garage data (js/cars.js).
 * Run with: npm test   (or: node --test)
 *
 * Every car needs a unique id, a colour, specs for the car panel, a gearbox and a
 * sound model, or the page shows an empty panel or a silent engine. Its silhouette must
 * draw too, or its garage card and the page backdrop stay blank.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// cars.js is written for the browser (window.ELECTRICSOUND_CARS), so load it with a fake window.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/cars.js'), 'utf8'), sandbox);
const CARS = sandbox.window.ELECTRICSOUND_CARS;

test('the garage has cars', () => {
  assert.ok(Array.isArray(CARS) && CARS.length > 0);
});

test('every car id is unique', () => {
  const ids = CARS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids: ' + ids.filter((id, i) => ids.indexOf(id) !== i).join(', '));
});

test('every car has a name, tag, line and hex colour', () => {
  for (const c of CARS) {
    for (const k of ['id', 'name', 'tag', 'line']) {
      assert.equal(typeof c[k], 'string', c.id + ': ' + k);
      assert.ok(c[k].trim().length > 0, c.id + ': empty ' + k);
    }
    assert.match(c.color, /^#[0-9a-f]{6}$/i, c.id + ': colour');
  }
});

test('every car has specs for the car panel', () => {
  for (const c of CARS) {
    const keys = Object.keys(c.specs || {});
    assert.ok(keys.length > 0, c.id + ': no specs');
    for (const k of keys) assert.ok(String(c.specs[k]).trim().length > 0, c.id + ': empty spec ' + k);
  }
});

test('gearbox and sound agree on engine type and redline', () => {
  for (const c of CARS) {
    assert.ok(c.drive.redline > c.drive.idle, c.id + ': redline above idle');
    assert.equal(c.sound.type === 'ev', c.drive.box === 'ev', c.id + ': EV gearbox goes with EV sound');
    assert.equal(c.sound.redline, c.drive.redline, c.id + ': redline');
  }
});

// The garage cards and the page backdrop draw each car with ElectricSoundArt.svg(). A typo in a
// shape (a missing number, a point with one coordinate) doesn't throw: it quietly writes "NaN" into
// the SVG path, and the browser then draws nothing for that car.
const Art = sandbox.window.ElectricSoundArt;

test('every car has a silhouette shape', () => {
  for (const c of CARS) {
    const s = c.shape;
    assert.ok(s, c.id + ': no shape');
    assert.equal(s.wheels.length, 2, c.id + ': two wheels');
    assert.ok(s.wheels[0] < s.wheels[1], c.id + ': front wheel before rear wheel');
    assert.ok(s.r > 0, c.id + ': wheel radius');
    assert.ok(s.top.length >= 3, c.id + ': roof line needs at least 3 points');
    for (const p of s.top.concat(s.win || [])) {
      assert.ok(Number.isFinite(p[0]) && Number.isFinite(p[1]), c.id + ': point ' + JSON.stringify(p));
    }
  }
});

test('every car renders to an SVG with real numbers only', () => {
  for (const c of CARS) {
    const svg = Art.svg(c);
    assert.match(svg, /^<svg [^>]*>[\s\S]*<\/svg>$/, c.id + ': one svg element');
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/, c.id + ': bad number in the drawing');
    const box = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    assert.equal(box.length, 4, c.id + ': viewBox has 4 numbers');
    assert.ok(box.every(Number.isFinite), c.id + ': viewBox ' + box.join(' '));
    assert.ok(box[2] > 0 && box[3] > 0, c.id + ': viewBox has a size');
    for (const cls of ['s-rim', 's-body', 's-tire', 's-hub']) {
      assert.match(svg, new RegExp('<path class="' + cls + '"[^>]* d="M[^"]+"'), c.id + ': ' + cls + ' path');
    }
  }
});

test('the silhouette uses the class it is given, and car-art by default', () => {
  const c = CARS[0];
  assert.match(Art.svg(c), /^<svg class="car-art"/);
  assert.match(Art.svg(c, 'bd-art'), /^<svg class="bd-art"/);
});
