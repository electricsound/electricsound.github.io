/*
 * ElectricSound audio keeper: brings the sound back after an interruption.
 *
 * A phone call, Siri or another app can pause the page's AudioContext. Its state
 * then stops being 'running' ('suspended', or 'interrupted' on iPhones) and the
 * engine is silent until somebody calls resume(). Browsers may refuse resume()
 * outside a tap or key press, so the keeper simply asks again at every good moment.
 *
 * It only needs an object with `state`, `resume()` and `addEventListener`, so it
 * can be tested without a browser: in the page it is window.ElectricSoundAudioKeeper,
 * in Node it is require('./js/audio-keeper.js').
 */
(function (root) {
  'use strict';

  // Coming back to the page. These may work without a tap.
  var RETURN_EVENTS = ['visibilitychange', 'pageshow', 'focus'];
  // Events that count as a user gesture. For touch that is the finger lifting, not
  // landing, and iPhones don't send 'click' for taps on plain parts of the page.
  var GESTURE_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];

  // ctx: the AudioContext. shouldPlay(): true while the engine is meant to be heard.
  function create(ctx, shouldPlay) {
    function isSilent() { return shouldPlay() && ctx.state !== 'running'; }

    function wake() {
      if (!isSilent() || ctx.state === 'closed') return;
      // A refusal is expected (the call is still going, or a tap is needed): the next event tries again.
      try { Promise.resolve(ctx.resume()).catch(function () {}); } catch (e) { /* same */ }
    }

    // win: the window. Capture phase, so a handler that stops an event can't hide it from us.
    // (visibilitychange fires on the document and passes through the window.)
    function listen(win) {
      ctx.addEventListener('statechange', wake);
      RETURN_EVENTS.concat(GESTURE_EVENTS).forEach(function (name) { win.addEventListener(name, wake, true); });
    }

    return { isSilent: isSilent, wake: wake, listen: listen };
  }

  var api = { create: create, RETURN_EVENTS: RETURN_EVENTS, GESTURE_EVENTS: GESTURE_EVENTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ElectricSoundAudioKeeper = api;
})(typeof window !== 'undefined' ? window : this);
