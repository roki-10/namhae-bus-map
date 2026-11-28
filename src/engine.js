(function () {
  'use strict';

  window.NamhaeBus = window.NamhaeBus || {};

  // "HH:MM" -> minutes since midnight. "07:05" -> 425
  function toMin(hhmm) {
    var parts = String(hhmm).split(':');
    return Number(parts[0]) * 60 + Number(parts[1]);
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  // minutes since midnight -> "HH:MM". 425 -> "07:05"
  function fmt(min) {
    var h = Math.floor(min / 60);
    var m = min % 60;
    return pad2(h) + ':' + pad2(m);
  }

  window.NamhaeBus.engine = { toMin: toMin, fmt: fmt };
})();
