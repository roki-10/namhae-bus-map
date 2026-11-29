(function () {
  'use strict';

  var passed = 0;

  function report(line) {
    window.parent.postMessage(line, '*');
  }

  function assert(condition, detail) {
    if (!condition) throw new Error(detail);
  }

  function check(name, test) {
    try {
      test();
      passed += 1;
      return true;
    } catch (error) {
      report('FAIL ' + name + ': ' + error.message);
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

  function assertPhoneViewport() {
    assert(window.innerWidth === 360, 'expected a 360px viewport, got ' + window.innerWidth + 'px');
  }

  function assertPairFits(app, destination) {
    var departure = '남해공용터미널';
    var pair = departure + ' → ' + destination;
    document.getElementById('from-stop').value = departure;
    document.getElementById('to-stop').value = destination;
    app.refresh();
    assert(document.getElementById('journey-list').children.length > 0, 'no journeys rendered for ' + pair);
    assert(document.getElementById('last-outbound').textContent.indexOf(pair) !== -1,
      'selected stop names did not render for ' + pair);
    ['now', 'timetable'].forEach(function (page) {
      app.showPage(page);
      assertOnlyPage(page);
      var root = document.documentElement;
      assert(root.scrollWidth <= root.clientWidth, '#' + page + ' is ' + root.scrollWidth +
        'px wide with ' + root.clientWidth + 'px available for ' + pair);
    });
  }

  function run() {
    if (!check('ui: default page is now', function () {
      assert(!window.location.hash, 'expected an empty hash');
      assertOnlyPage('now');
    })) return;

    var hashTimeout = window.setTimeout(function () {
      report('FAIL ui: hash opens timetable: hashchange did not finish');
    }, 1000);
    window.addEventListener('hashchange', function () {
      window.clearTimeout(hashTimeout);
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
        assertPhoneViewport();
        app.setClock(function () { return '16:33'; });
        assertPairFits(app, '상주');
        assertPairFits(app, '문의·양모리학교');
      })) return;

      if (!check('ui: tap targets', function () {
        assertPhoneViewport();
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

      report('PASS ' + passed);
    }, { once: true });
    window.location.hash = '#timetable';
  }

  // The preceding app script initializes synchronously after the Leaflet script.
  document.addEventListener('DOMContentLoaded', run);
})();
