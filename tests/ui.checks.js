(function () {
  'use strict';

  var passed = 0;
  var result;

  function assert(condition, detail) {
    if (!condition) throw new Error(detail);
  }

  function check(name, test) {
    try {
      test();
      passed += 1;
      return true;
    } catch (error) {
      result.textContent = 'FAIL ' + name + ': ' + error.message;
      return false;
    }
  }

  function assertOnlyPage(name) {
    ['now', 'timetable'].forEach(function (page) {
      var section = document.getElementById(page);
      assert(section, '#' + page + ' is missing');
      assert(section.hidden === (page !== name), '#' + page + ' has unexpected hidden state');
      assert((getComputedStyle(section).display !== 'none') === (page === name),
        '#' + page + ' has unexpected visibility');
    });
  }

  function run() {
    result = document.createElement('div');
    result.id = 'ui-result';
    document.body.appendChild(result);

    if (!check('ui: default page is now', function () {
      assert(!window.location.hash, 'expected an empty hash');
      assertOnlyPage('now');
    })) return;

    result.textContent = 'FAIL ui: hash opens timetable: hashchange did not finish';
    window.addEventListener('hashchange', function () {
      if (!check('ui: hash opens timetable', function () {
        assertOnlyPage('timetable');
      })) return;

      var app = window.NamhaeBus && window.NamhaeBus.app;
      if (!check('ui: font size saved and applied', function () {
        assert(app, 'app hooks are missing');
        app.applyFontSize('largest');
        var root = document.documentElement;
        assert(root.dataset.fontSize === 'largest', 'root data-font-size is ' + root.dataset.fontSize);
        var size = getComputedStyle(root).fontSize;
        assert(size === '28px', 'root font size is ' + size);
        assert(window.localStorage.getItem('namhae-bus.fontSize') === 'largest', 'font size was not saved');
      })) return;

      if (!check('ui: no horizontal scroll at largest', function () {
        document.getElementById('from-stop').value = '남해공용터미널';
        document.getElementById('to-stop').value = '상주';
        app.setClock(function () { return '16:33'; });
        app.refresh();
        ['now', 'timetable'].forEach(function (page) {
          app.showPage(page);
          assertOnlyPage(page);
          var width = document.documentElement.scrollWidth;
          assert(width <= window.innerWidth, '#' + page + ' is ' + width +
            'px wide in a ' + window.innerWidth + 'px viewport');
        });
      })) return;

      if (!check('ui: tap targets', function () {
        app.applyFontSize('normal');
        var buttons = document.querySelectorAll('#common button, #page-tabs button');
        assert(buttons.length, 'no common or page buttons found');
        Array.prototype.forEach.call(buttons, function (button) {
          var wasHidden = button.hidden;
          button.hidden = false;
          var height = button.getBoundingClientRect().height;
          button.hidden = wasHidden;
          assert(height >= 48, '#' + button.id + ' is ' + height + 'px tall');
        });
      })) return;

      result.textContent = 'PASS ' + passed;
    }, { once: true });
    window.location.hash = '#timetable';
  }

  // The preceding app script initializes synchronously after the Leaflet script.
  document.addEventListener('DOMContentLoaded', run);
})();
