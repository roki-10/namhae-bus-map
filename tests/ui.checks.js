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

      if (!check('ui: wait text fits at 28px', function () {
        assertPhoneViewport();
        document.getElementById('from-stop').value = '남해공용터미널';
        document.getElementById('to-stop').value = '상주';
        app.setClock(function () { return '04:25'; });
        app.showPage('now');
        function assertWaitFits(text) {
          var wait = document.querySelector('#journey-list .journey-wait');
          assert(wait && wait.textContent === text, 'expected ' + text);
          var height = wait.getBoundingClientRect().height;
          var lineHeight = parseFloat(getComputedStyle(wait).lineHeight);
          assert(height > 0 && height <= 2 * lineHeight + 1, 'wait text exceeds two lines: ' + text);
        }
        assertWaitFits('2시간 5분 남음');
        var time = document.getElementById('departure-time');
        time.value = '16:00';
        time.dispatchEvent(new Event('input'));
        assertWaitFits('16:00 기준 45분');
        document.getElementById('time-now').click();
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

      var journeys = document.getElementById('journey-list');
      var from = document.getElementById('from-stop');
      var to = document.getElementById('to-stop');
      var engine = window.NamhaeBus.engine;
      if (!check('ui: wait text first', function () {
        app.showPage('now');
        from.value = '남해공용터미널';
        to.value = '상주';
        app.setClock(function () { return '16:33'; });
        app.refresh();
        var first = journeys.firstElementChild;
        assert(first && first.firstElementChild, 'no first journey text');
        var leadingText = first.firstElementChild.textContent;
        assert(/^(약 )?\d+분 남음$|^(약 )?\d+시간( \d+분)? 남음$|^곧 출발$/.test(leadingText),
          'expected wait text first, got ' + leadingText);
      })) return;

      if (!check('ui: departed bus removed', function () {
        var departure = journeys.querySelector('.journey-times span');
        assert(departure, 'the first journey has no departure time');
        var time = departure.textContent.replace(/^약 /, '');
        assert(/^\d{2}:\d{2}$/.test(time), 'invalid departure time ' + time);
        app.setClock(function () { return engine.fmt(engine.toMin(time) + 1); });
        app.refresh();
        Array.prototype.forEach.call(journeys.querySelectorAll('.journey-times span:first-child'), function (span) {
          assert(span.textContent.replace(/^약 /, '') !== time, 'journey at ' + time + ' remained');
        });
      })) return;

      if (!check('ui: after last bus', function () {
        app.setClock(function () { return '22:30'; });
        app.refresh();
        var status = document.getElementById('result-status');
        var tomorrow = document.getElementById('tomorrow-first');
        assert(status.getClientRects().length && status.textContent === '오늘 남은 버스가 없어요',
          'end-of-day notice is missing');
        assert(tomorrow.getClientRects().length && tomorrow.textContent.indexOf('내일 첫차') !== -1,
          'tomorrow’s first bus is missing');
      })) return;

      var sangju = window.NAMHAE_DATA.stops.find(function (stop) { return stop.name === '상주'; });
      if (!check('ui: far location warns', function () {
        var warning = document.getElementById('location-notice');
        var message = '가까운 정류장이 멀어요. 정류장을 직접 골라 주세요';
        app.useLocation({ lat: 37.5665, lng: 126.978 });
        assert(warning.getClientRects().length && warning.textContent.indexOf(message) !== -1,
          'far location warning is missing');
        app.useLocation({ lat: sangju.lat, lng: sangju.lng });
        assert(!warning.getClientRects().length || warning.textContent.indexOf(message) === -1,
          'far location warning remains at 상주');
      })) return;

      if (!check('ui: kakao link', function () {
        from.value = '상주';
        app.refresh();
        var link = document.getElementById('kakao-directions');
        assert(link && link.getClientRects().length, 'Kakao link is missing');
        assert(link.getAttribute('href') === engine.kakaoDirectionsUrl(sangju), 'Kakao destination is incorrect');
        assert(link.target === '_blank' && link.rel === 'noopener', 'Kakao link must open safely in a new tab');
      })) return;

      var data = window.NAMHAE_DATA;
      var index = engine.buildIndex(data.timetables, data.stops);
      if (!check('ui: timetable lists whole day', function () {
        from.value = '남해공용터미널';
        to.value = '가천다랭이';
        app.setClock(function () { return '12:00'; });
        app.showPage('timetable');
        var rows = document.querySelectorAll('#timetable-list > li');
        var expected = engine.dayJourneys(index, from.value, to.value);
        assert(rows.length === expected.length, 'expected ' + expected.length + ' rows, found ' + rows.length);
        var foundEarlyBus = Array.prototype.some.call(rows, function (row) {
          return row.querySelector('.journey-times').textContent === '06:20 → 06:56' &&
            row.querySelector('.journey-route').textContent.indexOf('408번') !== -1;
        });
        assert(foundEarlyBus, '06:20 → 06:56 on 408번 is missing');
      })) return;

      if (!check('ui: past rows dimmed and next marked', function () {
        var rows = document.querySelectorAll('#timetable-list > li');
        var firstUpcoming = null;
        var pastCount = 0;
        var markedRows = [];
        Array.prototype.forEach.call(rows, function (row) {
          var departure = row.querySelector('.journey-times span').textContent.replace(/^약 /, '');
          var isPast = engine.toMin(departure) < engine.toMin('12:00');
          assert(row.classList.contains('past') === isPast, 'incorrect past state for ' + departure);
          var past = row.querySelector('.journey-past');
          assert(Boolean(past) === isPast, 'incorrect past label state for ' + departure);
          if (past) assert(past.textContent === '지남' && past.getClientRects().length, 'past label is not visible');
          if (isPast) pastCount += 1;
          else if (!firstUpcoming) firstUpcoming = row;
          if (row.querySelector('.journey-next')) markedRows.push(row);
        });
        assert(pastCount > 0 && firstUpcoming, 'expected both past and upcoming departures');
        assert(markedRows.length === 1, 'expected exactly one row marked ▶다음');
        assert(markedRows[0] === firstUpcoming, '▶다음 is not on the first upcoming row');
        var marker = firstUpcoming.querySelector('.journey-next');
        assert(marker.querySelector('[aria-hidden="true"]').textContent === '▶다음',
          'visible marker must be hidden from screen readers');
        assert(marker.querySelector('.visually-hidden').textContent === '다음 버스',
          'screen reader label is missing');
        assert(rows[rows.length - 1].querySelector('.journey-last').textContent === '오늘 막차',
          'last timetable row is not labelled');
      })) return;

      if (!check('ui: live tick moves the timetable marker', function () {
        assert(window.location.hash === '#timetable', 'expected #timetable');
        assertOnlyPage('timetable');
        var list = document.getElementById('timetable-list');
        var marker = list.querySelector('.journey-next');
        assert(marker, 'no next departure at 12:00');
        var oldIndex = Array.prototype.indexOf.call(list.children, marker.parentElement);
        var departure = marker.parentElement.querySelector('.journey-times span').textContent.replace(/^약 /, '');
        app.setClock(function () { return engine.fmt(engine.toMin(departure) + 1); });
        app.tick();
        var departed = list.children[oldIndex];
        assert(departed.classList.contains('past') && departed.querySelector('.journey-past').textContent === '지남',
          'the ' + departure + ' row did not become past');
        var next = list.querySelector('.journey-next');
        assert(next && Array.prototype.indexOf.call(list.children, next.parentElement) > oldIndex,
          'the next marker did not move to a later row');
      })) return;

      if (!check('ui: transfer rows labelled', function () {
        from.value = '가천다랭이';
        to.value = '상주';
        app.refresh();
        var expected = engine.dayJourneys(index, from.value, to.value);
        var rows = document.querySelectorAll('#timetable-list > li');
        assert(rows.length > 0 && rows.length === expected.length, 'expected all transfer rows');
        Array.prototype.forEach.call(rows, function (row, i) {
          var journey = expected[i];
          assert(journey.legs.length === 2, 'expected a transfer on row ' + (i + 1));
          var stop = index.stopsById[journey.legs[0].to.stop];
          assert(row.querySelector('.journey-route').textContent.indexOf(stop.name + '에서 갈아타기') !== -1,
            'missing transfer at ' + stop.name + ' on row ' + (i + 1));
        });
      })) return;

      report('PASS ' + passed);
    }, { once: true });
    window.location.hash = '#timetable';
  }

  // The preceding app script initializes synchronously after the Leaflet script.
  document.addEventListener('DOMContentLoaded', run);
})();
