/*
 * ElectricSound keyboard shortcuts: decides what a key press should do.
 *
 *   ↑ or W  gas (Test drive)      ↓ or S  brake (Test drive)
 *   R       hold to rev           [ or ]  previous or next car (also the two keys
 *                                         right of P, on any keyboard layout)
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
  // The same two keys by where they sit (to the right of P), whatever the layout
  // prints on them: ü and + on a German keyboard, ^ and $ on a French one. On those
  // keyboards typing [ itself takes AltGr or Option, so this is the easy way.
  var CAR_POSITION = { BracketLeft: -1, BracketRight: 1 };

  // Which way [ or ] should step, or 0 if this key press isn't one of them.
  function carStep(e) {
    if (CAR[e.key]) {
      // German, Spanish, Italian... keyboards type [ with AltGr (Windows, which reports it
      // as Ctrl+Alt) or Option (Mac, reported as Alt). That's still a [, so it counts.
      // Ctrl or Cmd on its own is a browser shortcut and stays with the browser.
      var altGr = !!(e.getModifierState && e.getModifierState('AltGraph'));
      return e.metaKey || (e.ctrlKey && !altGr) ? 0 : CAR[e.key];
    }
    if (HOLD[e.key] || e.metaKey || e.ctrlKey || e.altKey) return 0;
    return CAR_POSITION[e.code] || 0;
  }

  // What a keydown should do.
  //   e:   the KeyboardEvent (only key, code, repeat, target and the modifiers are read)
  //   app: { running, mode } of the app right now
  // Returns null when the page should handle the key as usual. Otherwise the caller
  // calls preventDefault() and then acts on one of:
  //   { car: -1 or 1 }   select the previous or next car
  //   { car: 0 }         a held [ or ] repeating: do nothing, but still swallow it
  //   { hold: 'gasHeld' | 'brakeHeld' | 'revHeld' }   set that flag until keyup
  function onKeyDown(e, app) {
    var hold = HOLD[e.key], dir = carStep(e);
    if (!dir && (!hold || e.metaKey || e.ctrlKey || e.altKey)) return null;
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
