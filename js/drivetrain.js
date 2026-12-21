/*
 * ElectricSound drivetrain: the virtual gearbox that turns road speed and
 * throttle into engine revs, the simple car physics behind Test drive, and the
 * throttle estimate behind GPS drive.
 *
 * Every function works on the app's `state` object (car, v, thrIn, gear, rpm…)
 * and changes it in place, so it can be tested with a plain object and no
 * browser: in the page it is window.ElectricSoundDrive, in Node it is
 * require('./js/drivetrain.js').
 *
 * `post(message)` sends a one-off sound to the synthesizer (a gearshift or
 * limiter "pop"); in the tests it just records them.
 */
(function (root) {
  'use strict';

  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };

  function reset(state) {
    state.gear = 0; state.shiftT = 0; state.shiftDir = 0; state.lastShift = 0;
    state.neutral = false; state.freeRpm = 0; state.cutT = 0; state.limT = 0; state.limiting = false;
  }

  function shift(state, dir, t, post) {
    var d = state.car.drive;
    state.gear += dir; state.shiftDir = dir; state.shiftT = d.shift; state.lastShift = t;
    if (dir > 0 && state.thrIn > 0.55 && (d.box === 'dct' || d.box === 'single' || d.box === 'seamless')) {
      post({ pop: (d.box === 'single' ? 0.9 : 0.45) * state.thrIn });
    }
  }

  // Test drive: the pedals (gasHeld, brakeHeld) move the car.
  function testPhysics(state, dt) {
    var d = state.car.drive, isEV = d.box === 'ev', v = state.v;
    state.thrIn = clamp(state.thrIn + clamp((state.gasHeld ? 1 : 0) - state.thrIn, -dt / 0.08, dt / 0.14), 0, 1);
    state.brake = clamp(state.brake + clamp((state.brakeHeld ? 1 : 0) - state.brake, -dt / 0.08, dt / 0.1), 0, 1);
    var pw = d.pw * 0.85;
    var vTop = d.gears[d.gears.length - 1] * 0.97 / 3.6;
    var drive = state.thrIn * Math.min(d.acc, pw / Math.max(v, 1));
    if (state.neutral || state.limiting) drive = 0;
    if (state.shiftT > 0 && state.shiftDir > 0 && (d.box === 'manual' || d.box === 'auto' || d.box === 'single')) drive = 0;
    var a = drive - (pw / (vTop * vTop * vTop)) * v * v;
    if (v > 0.05) {
      a -= 0.12;
      if (state.thrIn < 0.05) a -= isEV ? 1.6 : 0.4 + 0.9 * (state.rpm / d.redline);
    }
    a -= state.brake * 10.5;
    v += a * dt;
    if (v < 0) { v = 0; a = 0; }
    state.v = v; state.acc = a;
  }

  // GPS drive: there are no pedals, so work out how hard a real engine would be
  // working from the GPS filter's estimate `est` ({ v, a } in m/s and m/s², from
  // js/gps-filter.js). Smooths the speed, then sets the throttle from three parts:
  //   est.a / 2.8                 accelerating at 2.8 m/s² (0-60 mph in ~10 s) needs full throttle
  //   0.08                        what it takes to keep the engine turning over
  //   0.3 * (v / 40)²             air drag: holding 90 mph (40 m/s) costs another 0.3
  // Standing still, or slowing faster than 0.35 m/s² (braking, or lifting off), is a
  // closed throttle. The throttle follows that target over ~0.15 s so it never jumps.
  function gpsStep(state, est, dt) {
    state.v += (est.v - state.v) * (1 - Math.exp(-dt / 0.12));
    if (est.v === 0 && state.v < 0.15) state.v = 0;
    state.acc = est.a;
    var load = est.a / 2.8 + 0.08 + 0.3 * Math.pow(state.v / 40, 2);
    var target = state.v < 0.4 || est.a < -0.35 ? 0 : clamp(load, 0, 1);
    state.thrIn += (target - state.thrIn) * (1 - Math.exp(-dt / 0.15));
    state.brake = 0;
  }

  // Speed and throttle -> gear, revs and throttle for the synthesizer.
  // Returns the message for the synthesizer: { rpm, thr, cut }.
  function step(state, dt, t, post, random) {
    random = random || Math.random;
    var d = state.car.drive, red = d.redline, idle = d.idle, isEV = d.box === 'ev';
    var kmh = state.v * 3.6, thr = state.thrIn;
    var rpmT, thrOut, tau = 0.06;
    state.limiting = false;
    if (state.cutT > 0) state.cutT -= dt;

    var wantRev = state.revHeld && state.v < 2.5;
    if (wantRev && !state.neutral) { state.neutral = true; state.freeRpm = Math.max(state.rpm, idle); }

    if (state.neutral) {
      var cap = isEV ? red * 0.3 : red;
      if (wantRev) state.freeRpm += d.revUp * dt * (1 - 0.45 * state.freeRpm / red);
      else state.freeRpm -= d.revDown * dt * (0.4 + state.freeRpm / red);
      if (state.freeRpm >= cap) {
        state.freeRpm = cap;
        if (!isEV) { state.cutT = 0.075; state.freeRpm -= red * 0.04; post({ pop: 0.35 }); }
      }
      if (state.freeRpm < idle) state.freeRpm = idle;
      if (state.v >= 2.5 || (!wantRev && state.freeRpm <= idle + 40)) state.neutral = false;
      rpmT = state.freeRpm; thrOut = wantRev ? 1 : 0; tau = 0.03;
      state.label = isEV ? 'P' : 'N';
    } else if (isEV) {
      rpmT = red * kmh / d.gears[0];
      thrOut = thr; tau = 0.05;
      state.label = state.v < 0.3 ? 'P' : 'D';
    } else {
      var gears = d.gears, n = gears.length;
      var wheel = function (g) { return red * kmh / gears[g]; };
      if (state.v < 0.5 && thr < 0.05) state.gear = 0;
      if (state.gear >= n) state.gear = n - 1;
      if (state.shiftT > 0) {
        state.shiftT -= dt;
      } else if (t - state.lastShift > 0.25) {
        var r = wheel(state.gear);
        // hold the gear on a closed throttle so lift-off gives engine braking, not a string of upshifts
        var up = thr < 0.03 ? red * 0.82 : red * (0.36 + 0.615 * Math.pow(thr, 1.3));
        var down = Math.max(idle * 1.3, red * (0.16 + 0.36 * thr * thr));
        if (r > up && state.gear < n - 1 && wheel(state.gear + 1) > Math.max(idle * 1.15, down * 1.05)) shift(state, 1, t, post);
        else if (r < down && state.gear > 0 && wheel(state.gear - 1) < Math.min(red * 0.9, up * 0.95)) shift(state, -1, t, post);
      }
      rpmT = wheel(state.gear);
      if (state.gear === 0) rpmT = Math.max(rpmT, idle + (red * 0.4 - idle) * thr); // clutch slip off the line
      if (rpmT < idle) rpmT = idle;
      thrOut = thr;
      if (rpmT >= red) {
        rpmT = red; state.limiting = true;
        state.limT += dt;
        if (state.limT > 0.13) { state.limT = 0; state.cutT = 0.065; }
      }
      if (state.shiftT > 0) {
        tau = Math.max(0.02, d.shift * 0.45);
        if (state.shiftDir > 0) { if (d.box !== 'seamless') thrOut = thr * 0.05; }
        else thrOut = Math.max(thr, 0.5); // rev-match blip
      }
      state.label = String(state.gear + 1);
    }

    state.rpm += (rpmT - state.rpm) * (1 - Math.exp(-dt / tau));
    state.thrOut = thrOut;

    // starter crank, then a flare up to idle
    var since = t - state.startT, rpmOut = state.rpm, cut = state.cutT > 0;
    if (!isEV) {
      if (since < 0.42) { rpmOut = 230 + 80 * Math.sin(since * 40); thrOut = 0.4; state.rpm = rpmOut; }
      else if (since < 1.1) { var k = 1 - (since - 0.42) / 0.68; thrOut = Math.max(thrOut, 0.5 * k); rpmOut = Math.max(rpmOut, idle * (1 + 0.7 * Math.sin(Math.PI * Math.min(1, (since - 0.42) / 0.5)) * k)); state.rpm = rpmOut; }
      // a little hunting at idle keeps it alive
      state.wobble += (random() - 0.5) * dt * 6 - state.wobble * dt * 3;
      if (rpmOut < idle * 1.4) rpmOut *= 1 + clamp(state.wobble, -1, 1) * 0.02;
    }
    return { rpm: rpmOut, thr: thrOut, cut: cut };
  }

  var api = { reset: reset, shift: shift, testPhysics: testPhysics, gpsStep: gpsStep, step: step };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ElectricSoundDrive = api;
})(typeof window !== 'undefined' ? window : this);
