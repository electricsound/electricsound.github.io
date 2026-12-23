/*
 * Tests for the keyboard shortcuts (js/keys.js).
 * Run with: npm test   (or: node --test)
 *
 * press() builds a fake keydown with only the fields keys.js reads. By default the
 * engine is running in Test drive and nothing on the page has focus.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Keys = require('../js/keys.js');

const SLIDER = { tagName: 'INPUT', type: 'range' };
const TEXT_BOX = { tagName: 'INPUT', type: 'text' };

function press(key, { app = {}, ...event } = {}) {
  const e = { key, repeat: false, metaKey: false, ctrlKey: false, altKey: false, target: null, ...event };
  return Keys.onKeyDown(e, { running: true, mode: 'test', ...app });
}

test('each pedal key holds its pedal in Test drive', () => {
  for (const [key, hold] of [['ArrowUp', 'gasHeld'], ['w', 'gasHeld'], ['W', 'gasHeld'],
    ['ArrowDown', 'brakeHeld'], ['s', 'brakeHeld'], ['S', 'brakeHeld'], ['r', 'revHeld'], ['R', 'revHeld']]) {
    assert.deepEqual(press(key), { hold }, key);
  }
});

test('[ and ] step back and forward through the garage', () => {
  assert.deepEqual(press('['), { car: -1 });
  assert.deepEqual(press(']'), { car: 1 });
});

test('holding ] loads one car: the repeats are swallowed but do nothing', () => {
  assert.deepEqual(press(']', { repeat: true }), { car: 0 });
  assert.deepEqual(press('[', { repeat: true }), { car: 0 });
});

test('[ and ] change cars with the engine off too, in either mode', () => {
  for (const mode of ['test', 'gps']) {
    assert.deepEqual(press(']', { app: { running: false, mode } }), { car: 1 }, mode);
  }
});

test('with the engine off, the pedals and rev do nothing and the page keeps the keys', () => {
  for (const key of ['ArrowUp', 'ArrowDown', 'w', 's', 'r']) {
    assert.equal(press(key, { app: { running: false } }), null, key);
  }
});

test('in GPS drive there are no pedals, but R still revs', () => {
  const gps = { app: { mode: 'gps' } };
  for (const key of ['ArrowUp', 'ArrowDown', 'w', 's']) assert.equal(press(key, gps), null, key);
  assert.deepEqual(press('r', gps), { hold: 'revHeld' });
});

test('Ctrl, Cmd and Alt shortcuts are left to the browser (Cmd+R reloads, Ctrl+W closes the tab)', () => {
  for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
    for (const key of ['r', 'w', 's', 'ArrowUp', '[', ']']) {
      assert.equal(press(key, { [mod]: true }), null, `${mod} + ${key}`);
    }
  }
});

test('other keys are left alone', () => {
  for (const key of ['a', 'd', ' ', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'Tab', '1']) {
    assert.equal(press(key), null, JSON.stringify(key));
  }
});

test('the volume slider keeps its arrow keys, but W, S, R, [ and ] still work while it has focus', () => {
  assert.equal(press('ArrowUp', { target: SLIDER }), null);
  assert.equal(press('ArrowDown', { target: SLIDER }), null);
  assert.deepEqual(press('w', { target: SLIDER }), { hold: 'gasHeld' });
  assert.deepEqual(press('s', { target: SLIDER }), { hold: 'brakeHeld' });
  assert.deepEqual(press('r', { target: SLIDER }), { hold: 'revHeld' });
  assert.deepEqual(press(']', { target: SLIDER }), { car: 1 });
});

test('a text box, textarea or dropdown keeps every key, so typing never drives the car', () => {
  for (const target of [TEXT_BOX, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }]) {
    for (const key of ['w', 's', 'r', '[', ']', 'ArrowUp']) {
      assert.equal(press(key, { target }), null, `${target.tagName} ${key}`);
    }
  }
});

test('a focused button does not swallow the shortcuts', () => {
  assert.deepEqual(press('w', { target: { tagName: 'BUTTON' } }), { hold: 'gasHeld' });
  assert.deepEqual(press(']', { target: { tagName: 'BUTTON' } }), { car: 1 });
});

test('keyup releases the pedal whatever has focus, and ignores other keys', () => {
  assert.equal(Keys.onKeyUp({ key: 'w' }), 'gasHeld');
  assert.equal(Keys.onKeyUp({ key: 'S' }), 'brakeHeld');
  assert.equal(Keys.onKeyUp({ key: 'ArrowUp', target: SLIDER }), 'gasHeld');
  assert.equal(Keys.onKeyUp({ key: 'R', target: TEXT_BOX }), 'revHeld');
  assert.equal(Keys.onKeyUp({ key: ']' }), null);
  assert.equal(Keys.onKeyUp({ key: 'a' }), null);
});
