/*
 * ElectricSound keyboard shortcuts: decides what a key press should do.
 *
 *   ↑ or W  gas (Test drive)      ↓ or S  brake (Test drive)
 *   R       hold to rev           [ or ]  previous or next car
 *
 * It only decides; js/app.js does the work. Keeping the decision here means it can
 * be tested without a browser: in the page it is window.ElectricSoundKeys, in Node
 * it is require('./js/keys.js').
 */
(function (root) {
  'use strict';

  // Keys you hold down: the value is the state flag that is true while the key is down.
  var HOLD = { ArrowUp: 'gasHeld', w: 'gasHeld', W: 'gasHeld', ArrowDown: 'brakeHeld', s: 'brakeHeld', S: 'brakeHeld', r: 'revHeld', R: 'revHeld' };
  // Keys that step through the garage: the value is the direction.
  var CAR = { '[': -1, ']': 1 };

  // What a keydown should do.
  //   e:   the KeyboardEvent (only key, repeat, target and the modifier flags are read)
  //   app: { running, mode } of the app right now
  // Returns null when the page should handle the key as usual. Otherwise the caller
  // calls preventDefault() and then acts on one of:
  //   { car: -1 or 1 }   select the previous or next car
  //   { car: 0 }         a held [ or ] repeating: do nothing, but still swallow it
  //   { hold: 'gasHeld' | 'brakeHeld' | 'revHeld' }   set that flag until keyup
  function onKeyDown(e, app) {
    var hold = HOLD[e.key], dir = CAR[e.key];
    if ((!hold && !dir) || e.metaKey || e.ctrlKey || e.altKey) return null;
    // A focused form control keeps the keys it uses itself: every key in a text box, but
    // only the arrows on the volume slider, so W, S and R still work after touching it.
    var tg = e.target;
    if (tg && /^(TEXTAREA|SELECT)$/.test(tg.tagName)) return null;
    if (tg && tg.tagName === 'INPUT' && (tg.type !== 'range' || e.key.indexOf('Arrow') === 0)) return null;
    // [ and ] step through the garage, engine running or not. Holding the key
    // down loads one car, instead of spinning through all of them.
    if (dir) return { car: e.repeat ? 0 : dir };
    if (!app.running) return null;
    if (hold !== 'revHeld' && app.mode !== 'test') return null;
    return { hold: hold };
  }

  // Which held flag a keyup releases, or null. Released whatever has focus, so a
  // pedal can never stay stuck down.
  function onKeyUp(e) {
    return HOLD[e.key] || null;
  }

  var api = { onKeyDown: onKeyDown, onKeyUp: onKeyUp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ElectricSoundKeys = api;
})(typeof window !== 'undefined' ? window : this);
