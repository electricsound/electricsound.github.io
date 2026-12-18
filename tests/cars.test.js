/*
 * Tests for the garage data (js/cars.js).
 * Run with: npm test   (or: node --test)
 *
 * Every car needs a unique id, a colour, specs for the car panel, a gearbox and a
 * sound model, or the page shows an empty panel or a silent engine.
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
