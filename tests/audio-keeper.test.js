/*
 * Tests for bringing the sound back after an interruption (js/audio-keeper.js).
 * Run with: npm test   (or: node --test)
 *
 * FakeContext stands in for the browser's AudioContext. `allow` decides whether
 * resume() works, like a browser that refuses during a call or without a tap.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Keeper = require('../js/audio-keeper.js');

class FakeContext extends EventTarget {
  constructor() { super(); this.state = 'running'; this.allow = true; this.resumes = 0; }
  setState(s) { this.state = s; this.dispatchEvent(new Event('statechange')); }
  resume() {
    this.resumes++;
    if (!this.allow) return Promise.reject(new Error('not allowed'));
    this.setState('running');
    return Promise.resolve();
  }
}

function setup({ playing = true } = {}) {
  const ctx = new FakeContext(), win = new EventTarget(), app = { playing };
  const keeper = Keeper.create(ctx, () => app.playing);
  keeper.listen(win);
  return { ctx, win, app, keeper };
}

for (const state of ['suspended', 'interrupted']) {
  test(`an engine that gets ${state} comes back by itself when the browser allows it`, () => {
    const { ctx, keeper } = setup();
    ctx.setState(state);
    assert.equal(ctx.state, 'running');
    assert.equal(keeper.isSilent(), false);
  });
}

for (const name of [...Keeper.RETURN_EVENTS, ...Keeper.GESTURE_EVENTS]) {
  test(`a refused resume is tried again on ${name}`, () => {
    const { ctx, win, keeper } = setup();
    ctx.allow = false;
    ctx.setState('interrupted'); // the call starts: resume is refused
    assert.equal(keeper.isSilent(), true);
    ctx.allow = true; // the call is over, but nothing tells the page
    win.dispatchEvent(new Event(name));
    assert.equal(ctx.state, 'running');
    assert.equal(keeper.isSilent(), false);
  });
}

test('a refused resume is asked once per event, not in a loop', async () => {
  const { ctx, win } = setup();
  ctx.allow = false;
  ctx.setState('interrupted');
  await new Promise((r) => setTimeout(r, 20)); // an unhandled rejection would fail the test here
  assert.equal(ctx.resumes, 1);
  win.dispatchEvent(new Event('click'));
  assert.equal(ctx.resumes, 2);
});

test('a resume() that throws is survived', () => {
  const { ctx, win, keeper } = setup();
  ctx.resume = () => { throw new Error('InvalidStateError'); };
  ctx.setState('suspended');
  win.dispatchEvent(new Event('click'));
  assert.equal(keeper.isSilent(), true);
});

test('a stopped engine is never woken and does not count as silent', () => {
  const { ctx, win, keeper } = setup({ playing: false });
  ctx.setState('suspended');
  win.dispatchEvent(new Event('click'));
  assert.equal(ctx.resumes, 0);
  assert.equal(keeper.isSilent(), false);
});

test('taps while the sound is fine do nothing', () => {
  const { ctx, win } = setup();
  win.dispatchEvent(new Event('click'));
  assert.equal(ctx.resumes, 0);
});

test('a closed context is reported as silent but cannot be resumed', () => {
  const { ctx, win, keeper } = setup();
  ctx.setState('closed');
  win.dispatchEvent(new Event('click'));
  assert.equal(ctx.resumes, 0);
  assert.equal(keeper.isSilent(), true);
});
