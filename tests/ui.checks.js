(function () {
  'use strict';

  var app = window.NamhaeBus.app;
  var engine = window.NamhaeBus.engine;
  var stops = window.NAMHAE_DATA.stops;
  var sangju = stops.find(function (stop) { return stop.id === '상주'; });
  var denied = failedLocation(1);
  var timedOut = failedLocation(3);
  var pending = { geolocation: { getCurrentPosition: function () {} } };
  var failureMessage = '위치를 찾지 못했어요. 직접 골라 주세요';
  var tests = [];
  var pages = ['now', 'timetable', 'map'];
  var sizes = ['small', 'normal', 'large', 'largest'];
  var fontKey = 'namhae-bus.fontSize';
  var fromKey = 'namhae-bus.lastFrom';
  var toKey = 'namhae-bus.lastTo';
  var recentKey = 'namhae-bus.recentTo';
  var homeHintKey = 'namhae-bus.homeHintDismissed';
  var result = document.createElement('div');
  result.id = 'ui-result';
  document.body.appendChild(result);

  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function byId(id) { return document.getElementById(id); }
  function tab(name) { return document.querySelector('[role="tab"][aria-controls="' + name + '"]'); }
  function toggle() { return document.querySelector('button[aria-controls="planner"]'); }
  function visible(node) {
    return node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
  }
  function assert(ok, detail) { if (!ok) throw new Error(detail); }
  function eq(actual, expected, label) {
    assert(actual === expected, label + ': expected ' + expected + ', got ' + actual);
  }

  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Inspect motion synchronously. Layout checks need the resting geometry, even
  // when Chrome's virtual clock hasn't advanced since the click.
  function finishMotion(root) {
    root.getAnimations({ subtree: true }).forEach(function (animation) {
      if (animation.effect.getComputedTiming().endTime !== Infinity) animation.finish();
    });
  }

  function motion(node, name, duration, delay, iterations) {
    var animations = node.getAnimations();
    var label = (node.id || node.tagName) + ' ' + (name || 'at rest');
    eq(animations.length, name && !reduced ? 1 : 0, label);
    if (!animations.length) return;
    var animation = animations[0];
    eq(animation.animationName, name, label);
    var timing = animation.effect.getComputedTiming();
    eq(timing.duration, duration, label + ' duration');
    eq(timing.delay, delay || 0, label + ' delay');
    eq(timing.iterations, iterations || 1, label + ' iterations');
    return animation;
  }

  function failedLocation(code) {
    return { geolocation: { getCurrentPosition: function (ok, fail) { fail({ code: code }); } } };
  }

  function position(stop) {
    return { coords: { latitude: stop.lat, longitude: stop.lng } };
  }

  function withPointer(coarse, check) {
    var original = window.matchMedia;
    window.matchMedia = function (query) {
      return query === '(pointer: coarse)' ? { matches: coarse } : original.call(window, query);
    };
    try {
      check();
    } finally {
      window.matchMedia = original;
    }
  }

  function typeStop(input, value) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function press(input, key) {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }));
  }

  function checkPage(name) {
    pages.forEach(function (page) {
      eq(byId(page).hidden, page !== name, page + ' hidden');
      eq(visible(byId(page)), page === name, page + ' visibility');
      eq(tab(page).getAttribute('aria-selected'), String(page === name), page + ' selected');
    });
  }

  function waitForHash(name, action) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        window.removeEventListener('hashchange', changed);
        reject(new Error('no hashchange for ' + name));
      }, 2000);
      function changed() {
        clearTimeout(timer);
        resolve();
      }
      window.addEventListener('hashchange', changed, { once: true });
      action();
    });
  }

  function clickTab(name, key) {
    return waitForHash(name, function () {
      if (key) press(document.activeElement, key);
      else tab(name).click();
    });
  }

  function checkLayouts(check) {
    app.setStops('남해공용터미널', '상주');
    assert(byId('journey-list').children.length > 0, 'layout needs current buses');
    toggle().click();
    assert(visible(byId('planner')), 'planner did not open');
    pages.forEach(function (page) {
      app.showPage(page);
      checkPage(page);
      check(page);
    });
    var from = byId('from-stop');
    typeStop(from, from.value);
    check('suggestions');
    press(from, 'Escape');
    var originalHash = location.hash;
    byId('open-settings').click();
    assert(visible(byId('settings')), 'settings did not open');
    eq(location.hash, originalHash, 'settings hash');
    check('settings');
  }

  test('ui: default page is now', function () {
    eq(location.hash, '', 'initial hash');
    eq(tab('now').textContent, '지금 버스', 'now tab');
    checkPage('now');
  });

  test('ui: now fragment keeps the header in view', async function () {
    app.setStops('남해공용터미널', '상주');
    finishMotion(byId('bus-app'));
    assert(document.documentElement.scrollHeight > innerHeight, 'need a scrollable page');
    eq(location.hash, '', 'start without a fragment');
    window.scrollTo(0, 0);
    await waitForHash('now', function () { location.hash = 'now'; });
    eq(window.scrollY, 0, 'home-screen fragment');
    tab('now').click();
    eq(window.scrollY, 0, 'selected tab');
  });

  test('ui: segment switches views', async function () {
    eq(tab('timetable').textContent, '전체 시간표', 'timetable tab');
    await clickTab('timetable');
    eq(location.hash, '#timetable', 'timetable hash');
    checkPage('timetable');
    eq(tab('map').textContent, '지도', 'map tab');
    await clickTab('map');
    eq(location.hash, '#map', 'map hash');
    checkPage('map');
  });

  test('ui: summary toggles planner', function () {
    eq(toggle().textContent, '바꾸기', 'toggle label');
    eq(byId('planner').hidden, true, 'initial planner hidden');
    eq(toggle().getAttribute('aria-expanded'), 'false', 'initial expanded');
    toggle().click();
    eq(byId('planner').hidden, false, 'planner hidden after click');
    eq(toggle().getAttribute('aria-expanded'), 'true', 'expanded after click');
    toggle().click();
    eq(byId('planner').hidden, true, 'planner hidden after second click');
    eq(toggle().getAttribute('aria-expanded'), 'false', 'collapsed again');
  });

  test('ui: font size saved and applied', function () {
    var root = document.documentElement;
    app.applyFontSize('largest');
    eq(root.dataset.fontSize, 'largest', 'font size setting');
    eq(getComputedStyle(root).fontSize, '22px', 'largest');
    eq(localStorage.getItem(fontKey), 'largest', 'saved font size');
    app.applyFontSize('normal');
    eq(getComputedStyle(root).fontSize, '16px', 'normal');
    localStorage.setItem(fontKey, 'large');
    app.startup(denied);
    eq(getComputedStyle(root).fontSize, '19px', 'saved size on startup');
    localStorage.setItem(fontKey, 'larger');
    app.startup(denied);
    eq(root.dataset.fontSize, 'largest', 'old largest size');
    eq(getComputedStyle(root).fontSize, '22px', 'old larger setting');
    localStorage.setItem(fontKey, 'unknown');
    app.startup(denied);
    eq(getComputedStyle(root).fontSize, '16px', 'invalid saved size');
  });

  test('ui: home hint rules', function () {
    ['iPhone', 'iPad', 'iPod'].forEach(function (device) {
      eq(app.homeHintNeeded({ userAgent: 'Mozilla/5.0 (' + device + ')', standalone: false, dismissed: false }),
        true, device + ' browser');
    });
    eq(app.homeHintNeeded({ userAgent: 'Android', standalone: false, dismissed: false }), false, 'Android');
    eq(app.homeHintNeeded({ userAgent: 'iPhone', standalone: true, dismissed: false }), false, 'installed');
    eq(app.homeHintNeeded({ userAgent: 'iPhone', standalone: false, dismissed: true }), false, 'dismissed');
    var manifest = document.querySelector('head link[rel="manifest"]');
    var next = manifest.nextSibling;
    localStorage.removeItem(homeHintKey);
    manifest.remove();
    try {
      app.startup({ userAgent: 'iPhone', standalone: false, geolocation: timedOut.geolocation });
      eq(byId('home-hint').hidden, true, 'hint in an Artifact fragment');
    } finally {
      document.head.insertBefore(manifest, next);
    }
  });

  test('ui: home hint dismiss', function () {
    var options = { userAgent: 'iPhone', standalone: false, geolocation: timedOut.geolocation };
    localStorage.removeItem(homeHintKey);
    app.startup(options);
    var hint = byId('home-hint');
    assert(visible(hint), 'missing home hint');
    var message = hint.querySelector('p');
    eq(message.textContent, "홈 화면에 추가하면 앱처럼 열려요. 공유 버튼을 누르고 '홈 화면에 추가'를 고르세요.", 'hint text');
    var close = hint.querySelector('button');
    eq(close.textContent, '닫기', 'dismiss label');
    eq(close.querySelector('svg'), null, 'dismiss is a word button');
    var summary = byId('summary').getBoundingClientRect();
    assert(hint.getBoundingClientRect().bottom <= summary.top, 'hint must precede summary');
    eq(message.getBoundingClientRect().left, summary.left, 'hint left edge');
    eq(close.getBoundingClientRect().left, summary.left, 'dismiss left edge');
    checkTapTarget(close);
    close.click();
    eq(visible(hint), false, 'dismiss must hide hint');
    eq(localStorage.getItem(homeHintKey), '1', 'saved dismissal');
    app.startup(options);
    eq(visible(hint), false, 'dismissal must survive startup');
  });

  // Run the built worker in isolation. Only the worker sees the simulated clock.
  function fakeWorker(fetch) {
    var scope = 'https://example.test/namhae-bus-map/';
    var handlers = {};
    var timers = new Map();
    var now = 0;
    var worker = { index: scope + 'index.html', entries: new Map(), writes: [], deleted: [], claimed: false };
    function key(request) {
      return new URL(typeof request === 'string' ? request : request.url, scope).href;
    }
    var cache = {
      match: async function (request) { return worker.entries.get(key(request)); },
      put: async function (request, response) {
        worker.writes.push(key(request));
        worker.entries.set(key(request), response);
      }
    };
    var current = window.NAMHAE_WORKER_SOURCE.match(/namhae-bus-[0-9a-f]{12}/)[0];
    var caches = {
      open: async function (name) { eq(name, current, 'current cache'); return cache; },
      keys: async function () { return [current, 'namhae-bus-old', 'other', 'x-namhae-bus-', 'namhae-bus-older']; },
      delete: async function (name) { worker.deleted.push(name); }
    };
    var clients = { claim: async function () { worker.claimed = true; } };
    var self = {
      location: new URL('sw.js', scope), registration: { scope: scope }, clients: clients,
      addEventListener: function (name, handler) { handlers[name] = handler; }
    };
    function schedule(fn, delay) { timers.set(fn, now + delay); return fn; }
    function cancel(fn) { timers.delete(fn); }
    worker.advance = async function (ms) {
      // Drain promise jobs before moving the clock and after firing due callbacks.
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
      now += ms;
      timers.forEach(function (due, fn) {
        if (due <= now) { timers.delete(fn); fn(); }
      });
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
    };
    var runWorker = new Function('self', 'caches', 'fetch', 'clients', 'setTimeout', 'clearTimeout',
      window.NAMHAE_WORKER_SOURCE);
    runWorker(self, caches, fetch, clients, schedule, cancel);
    function dispatch(name, request) {
      var work = [];
      var event = {
        request: request,
        waitUntil: function (promise) { work.push(promise); },
        done: function () { return Promise.all(work); },
        respondWith: function (promise) {
          event.response = Promise.resolve(promise).then(function (answer) {
            event.answer = answer;
            return answer;
          });
        }
      };
      handlers[name](event);
      return event;
    }
    worker.load = function (path, mode, method) {
      return dispatch('fetch', { url: key(path), mode: mode || 'navigate', method: method || 'GET' });
    };
    worker.activate = function () { return dispatch('activate').done(); };
    return worker;
  }

  function freshResponse(request) {
    return { ok: true, url: request.url, clone: function () { return this; } };
  }

  test('ui: worker answers from the phone on a weak signal', async function () {
    var succeed, fail;
    var worker = fakeWorker(function () {
      return new Promise(function (resolve, reject) { succeed = resolve; fail = reject; });
    });
    var saved = { ok: true };
    worker.entries.set(worker.index, saved);
    var stalled = worker.load('./');
    await worker.advance(2999);
    eq(stalled.answer, undefined, 'answered before 3 seconds');
    await worker.advance(1);
    eq(stalled.answer, saved, 'no saved page at 3 seconds');
    var finished = false;
    var background = stalled.done().then(function () { finished = true; });
    await worker.advance(0);
    eq(finished, false, 'network no longer held by waitUntil');
    var fresh = freshResponse(stalled.request);
    succeed(fresh);
    await background;
    eq(worker.entries.get(worker.index), fresh, 'late response did not refresh the page');

    var lateError = worker.load('./index.html');
    await worker.advance(3000);
    eq(lateError.answer, fresh, 'saved page before late error');
    fail(new Error('late failure'));
    await lateError.done();
    var offline = worker.load('./');
    fail(new Error('offline'));
    await worker.advance(0);
    eq(offline.answer, fresh, 'fast failure waited for timeout');
    var unavailable = worker.load('./');
    succeed({ ok: false, status: 503 });
    await worker.advance(0);
    eq(unavailable.answer, fresh, 'HTTP error waited for timeout');

    worker.entries.clear();
    var first = worker.load('./');
    await worker.advance(6000);
    eq(first.answer, undefined, 'gave up without a saved page');
    succeed(fresh);
    eq(await first.response, fresh, 'lost first online response');
    await first.done();
  });

  test('ui: worker waits for a complete body when a page is saved', async function () {
    var sendHeaders;
    var worker = fakeWorker(function () {
      return new Promise(function (resolve) { sendHeaders = resolve; });
    });
    // A pending native stream read pauses headless Chrome's virtual clock.
    // Each clone observes the same body promise, settled by the check.
    function pageResponse(url, body) {
      return {
        ok: true, status: 200, type: 'basic', url: url, body: body,
        clone: function () { return pageResponse(url, body); },
        arrayBuffer: async function () { return new TextEncoder().encode(await body).buffer; },
        text: function () { return body; }
      };
    }

    function startPage(event) {
      var page = {};
      var body = new Promise(function (resolve, reject) {
        page.complete = resolve;
        page.fail = reject;
      });
      page.response = pageResponse(event.request.url, body);
      sendHeaders(page.response);
      return page;
    }

    var saved = pageResponse(worker.index, Promise.resolve('saved page'));
    worker.entries.set(worker.index, saved);
    var stalled = worker.load('./');
    await worker.advance(1500);
    var page = startPage(stalled);
    await worker.advance(1499);
    eq(stalled.answer, undefined, 'returned a partial page before 3 seconds');
    await worker.advance(1);
    eq(stalled.answer, saved, 'headers restarted the 3 second limit');
    eq(worker.entries.get(worker.index), saved, 'stored an incomplete page');
    page.complete('first half and second half');
    await stalled.done();
    var updated = worker.entries.get(worker.index);
    eq(await updated.clone().text(), 'first half and second half', 'late complete page missing');

    var broken = worker.load('./');
    page = startPage(broken);
    await worker.advance(100);
    page.fail(new Error('connection lost'));
    await worker.advance(0);
    eq(broken.answer, updated, 'broken body did not fall back immediately');
    await broken.done();
    eq(worker.entries.get(worker.index), updated, 'broken body replaced saved page');

    var quick = worker.load('./');
    page = startPage(quick);
    await worker.advance(100);
    page.complete('delivered in time');
    await quick.done();
    await worker.advance(0);
    eq(quick.answer, page.response, 'complete body did not win before the deadline');
    eq(await quick.answer.text(), 'delivered in time', 'fresh body unreadable');

    worker.entries.clear();
    var first = worker.load('./');
    page = startPage(first);
    await worker.advance(0);
    eq(first.answer, page.response, 'first load waited for a complete body');
    page.complete('first visit');
    eq(await first.answer.text(), 'first visit', 'first load body unreadable');
    await first.done();
  });

  test('ui: worker leaves other origins and posts alone', function () {
    var calls = 0;
    var worker = fakeWorker(function () { calls++; });
    ['https://dapi.kakao.com/v2/maps/sdk.js', 'https://t1.daumcdn.net/tile',
      'https://fonts.googleapis.com/css2'].forEach(function (url) {
      eq(worker.load(url, 'no-cors').response, undefined, 'intercepted ' + url);
    });
    eq(worker.load('./', 'same-origin', 'POST').response, undefined, 'intercepted POST');
    eq(calls, 0, 'unexpected network call');
  });

  test('ui: worker keeps one page copy', async function () {
    var redirect = { type: 'opaqueredirect', ok: false };
    var worker = fakeWorker(async function (request) {
      return request.url.endsWith('?redirect') ? redirect : freshResponse(request);
    });
    for (var path of ['./?a=1', './?a=2', './index.html?a=3']) {
      var page = worker.load(path);
      eq((await page.response).url, page.request.url, 'network URL');
      await page.done();
      eq(worker.entries.size, 1, 'extra page copy');
      eq(worker.entries.get(worker.index).url, page.request.url, 'wrong page key');
    }
    var moved = worker.load('./?redirect');
    eq(await moved.response, redirect, 'redirect hidden by saved page');
    await moved.done();
    eq(worker.writes.length, 3, 'redirect cached');
    var asset = worker.load('./icon-192.png?v=2', 'same-origin');
    await asset.response;
    await asset.done();
    assert(worker.entries.has(asset.request.url), 'asset lost its query');
  });

  test('ui: worker drops old caches', async function () {
    var worker = fakeWorker();
    await worker.activate();
    eq(worker.deleted.sort().join(','), 'namhae-bus-old,namhae-bus-older', 'deleted caches');
    eq(worker.claimed, true, 'clients not claimed');
  });

  test('ui: no horizontal scroll at largest', function () {
    app.applyFontSize('largest');
    function checkWidth(page) {
      var width = document.documentElement.scrollWidth;
      assert(width <= window.innerWidth, page + ': ' + width + ' > ' + window.innerWidth);
      assert(width <= document.documentElement.clientWidth, page + ': ' + width + ' > layout width');
      document.querySelectorAll('#journey-list, #timetable-list, #last-buses, [role="listbox"], #recent-to, #settings')
        .forEach(function (node) {
          if (visible(node)) eq(node.scrollWidth, node.clientWidth, page + ' overflow in ' + node.id);
        });
    }
    app.setStops('나비생태공원', '내산');
    var time = byId('departure-time');
    time.value = '00:00';
    time.dispatchEvent(new Event('change', { bubbles: true }));
    checkWidth('edited time with estimated departures');
    byId('time-now').click();
    checkLayouts(checkWidth);
    eq(byId('summary').textContent, '남해공용터미널 출발 · 상주 도착', 'stop summary');
  });

  // Include pseudo-elements and SVG children. A neighbour winning a hit counts as a miss.
  function checkTapTarget(node) {
    node.scrollIntoView({ block: 'center', inline: 'nearest' });
    var box = node.getBoundingClientRect();
    var x = box.left + box.width / 2;
    var y = box.top + box.height / 2;
    var name = (node.id || node.textContent) + ' at ' + document.documentElement.dataset.fontSize;
    function hit(left, top) { return node.contains(document.elementFromPoint(left, top)); }
    function checkSpan(horizontal) {
      var hits = 0;
      for (var offset = -21.5; offset < 22; offset++) {
        if (horizontal ? hit(x + offset, y) : hit(x, y + offset)) hits++;
        else assert(Math.abs(offset) === 21.5, name + ' lost tap at offset ' + offset);
      }
      assert(hits >= 43, name + ' tap span ' + hits);
    }
    checkSpan(false);
    if (node.matches('button')) checkSpan(true);
    if (node.matches('a, [role="option"]')) assert(box.height >= 44, name + ' box height ' + box.height);
    if (node.closest('.segments, #recent-to')) {
      assert(hit(box.left + 1, y) && hit(box.right - 1, y), name + ' tap stolen near divider');
    }
  }

  test('ui: tap targets', function () {
    localStorage.removeItem(homeHintKey);
    app.startup({ userAgent: 'iPhone', standalone: false, geolocation: timedOut.geolocation });
    checkLayouts(function (page) {
      var root = page === 'settings' ? byId('settings') : byId('bus-app');
      finishMotion(root);
      sizes.forEach(function (size) {
        app.applyFontSize(size);
        root.querySelectorAll('button, input, a, [role="option"]').forEach(function (node) {
          if (visible(node) && !node.closest('#bus-map')) checkTapTarget(node);
        });
      });
    });
  });

  test('ui: compact controls', function () {
    app.applyFontSize('normal');
    checkLayouts(function (page) {
      var root = page === 'settings' ? byId('settings') : byId('bus-app');
      root.querySelectorAll('button, input, .segments').forEach(function (node) {
        if (!visible(node)) return;
        var style = getComputedStyle(node);
        var rect = node.getBoundingClientRect();
        if (node.matches('.segments button')) {
          eq(style.fontSize, '14px', 'segment text');
          eq(style.borderTopWidth, '0px', 'segment button border');
          return;
        }
        if (node.matches('.segments')) {
          eq(style.borderTopWidth, '1px', 'segment frame');
          assert(rect.width < node.parentElement.clientWidth - 32, 'segments fill the row');
        }
        if (node.matches('input')) {
          eq(style.fontSize, '16px', 'input text');
          eq(style.backgroundClip, 'padding-box', 'input background');
          eq(style.borderTopWidth, '4px', 'top tap edge');
          eq(style.borderBottomWidth, '4px', 'bottom tap edge');
          eq(rect.height - 8, 36, node.id + ' visible height');
        } else {
          eq(rect.height, 36, (node.id || node.textContent) + ' visible height');
        }
      });
    });
    byId('settings').close();
    app.applyFontSize('largest');
    pages.forEach(function (page) {
      var button = tab(page);
      var range = document.createRange();
      range.selectNodeContents(button);
      var bounds = range.getBoundingClientRect();
      var box = button.getBoundingClientRect();
      assert(bounds.height <= parseFloat(getComputedStyle(button).lineHeight) &&
        bounds.left >= box.left && bounds.right <= box.right, page + ' title does not fit on one line');
    });
  });

  test('ui: one-line fields', function () {
    app.setStops('남해공용터미널', '상주');
    toggle().click();
    var order = Array.from(byId('planner').querySelectorAll('input, button[id], a'), function (node) {
      assert(visible(node) && node.tabIndex === 0, node.id + ' keyboard access');
      return node.id;
    });
    eq(order.join(' '), 'from-stop locate-me directions to-stop swap-stops departure-time time-now', 'planner order');
    function middle(node) {
      var rect = node.getBoundingClientRect();
      return rect.top + rect.height / 2;
    }
    sizes.forEach(function (size) {
      app.applyFontSize(size);
      var font = getComputedStyle(document.documentElement).fontSize;
      [['from-stop', 'locate-me'], ['to-stop', 'swap-stops'], ['departure-time', 'time-now']].forEach(function (ids) {
        var input = byId(ids[0]);
        var label = input.labels[0];
        var button = byId(ids[1]);
        var rect = input.getBoundingClientRect();
        eq(getComputedStyle(input).fontSize, font, input.id + ' text size');
        assert(rect.width <= 12 * parseFloat(font) + 1, input.id + ' wider than 12em');
        assert(Math.abs(middle(label) - middle(input)) <= 1 && Math.abs(middle(button) - middle(input)) <= 1 &&
          label.getBoundingClientRect().right <= rect.left && rect.right <= button.getBoundingClientRect().left,
          input.id + ' label, box and button alignment');
      });
      ['from', 'to'].forEach(function (side) {
        var input = byId(side + '-stop');
        typeStop(input, input.value);
        var list = byId(side + '-suggest');
        var next = byId(side === 'from' ? 'to-stop' : 'departure-time');
        var box = list.getBoundingClientRect();
        assert(visible(list) && box.top >= input.getBoundingClientRect().bottom &&
          box.bottom <= next.getBoundingClientRect().top, side + ' list overlaps a field');
        eq(box.width, byId('planner').clientWidth, side + ' suggestion width');
        if (side === 'to') {
          var recent = byId('recent-to').getBoundingClientRect();
          eq(recent.width, box.width, 'recent destinations width');
          assert(recent.top >= box.bottom && recent.bottom <= next.getBoundingClientRect().top, 'recent overlap');
        }
        press(input, 'Escape');
      });
    });
  });

  test('ui: buttons beside suggestions', function () {
    app.setStops('남해공용터미널', '상주');
    toggle().click();
    function pressBeside(side, button) {
      var input = byId(side + '-stop');
      input.focus();
      typeStop(input, input.value);
      var list = byId(side + '-suggest');
      assert(visible(list), side + ' suggestions missing');
      button.querySelector('svg').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      assert(list.hidden, side + ' suggestions still open');
      button.focus();
      button.click();
      assert(visible(byId('planner')), 'manually opened planner closed');
    }
    pressBeside('from', byId('locate-me'));
    eq(byId('location-warning').textContent, failureMessage, 'location retry');
    pressBeside('to', byId('swap-stops'));
    eq(byId('summary').textContent, '상주 출발 · 남해공용터미널 도착', 'swap beside input');
  });

  test('ui: segment mark', async function () {
    function checkMark(chosen) {
      var group = chosen.parentElement;
      finishMotion(group);
      var marks = group.querySelectorAll('.segment-mark');
      eq(marks.length, 1, 'one mark per group');
      var mark = marks[0];
      eq(mark.getAttribute('aria-hidden'), 'true', 'decorative mark');
      eq(getComputedStyle(mark).backgroundColor, getComputedStyle(toggle()).color, 'accent behind selection');
      eq(group.querySelectorAll('[aria-selected="true"], [aria-pressed="true"]').length, 1, 'one choice');
      assert(chosen.matches('[aria-selected="true"], [aria-pressed="true"]'), 'wrong choice ' + chosen.textContent);
      eq(getComputedStyle(chosen).backgroundColor, 'rgba(0, 0, 0, 0)', 'clear button over mark');
      var rect = chosen.getBoundingClientRect();
      var blue = mark.getBoundingClientRect();
      ['left', 'top', 'width', 'height'].forEach(function (side) {
        assert(Math.abs(rect[side] - blue[side]) <= 1, chosen.textContent + ' mark ' + side);
      });
      checkContrast(chosen, mark);
    }
    var root = document.documentElement;
    var original = root.dataset.theme;
    try {
      ['light', 'dark'].forEach(function (theme) {
        root.dataset.theme = theme;
        sizes.forEach(function (size) {
          byId('open-settings').click();
          var button = document.querySelector('[data-size="' + size + '"]');
          button.click();
          checkMark(button);
          byId('settings').close();
          pages.forEach(function (page) {
            app.showPage(page);
            checkMark(tab(page));
            eq(tab(page).tabIndex, 0, 'selected tab is focusable');
          });
        });
      });
    } finally {
      if (original === undefined) delete root.dataset.theme;
      else root.dataset.theme = original;
    }
    app.showPage('now');
    tab('now').focus();
    await clickTab('timetable', 'ArrowRight');
    eq(document.activeElement, tab('timetable'), 'arrow focus');
    eq(tab('now').tabIndex, -1, 'old tab out of focus order');
    checkMark(tab('timetable'));
    await clickTab('map', 'ArrowRight');
    eq(document.activeElement, tab('map'), 'second arrow focus');
    eq(tab('timetable').tabIndex, -1, 'previous tab out of focus order');
    checkPage('map');
    checkMark(tab('map'));
  });

  test('ui: compact cards', function () {
    app.applyFontSize('normal');
    app.setStops('남해공용터미널', '상주');
    var cards = currentCards();
    var direct = Array.from(cards).find(function (card) {
      return card.querySelectorAll('.journey-route').length === 1 && !card.querySelector('.journey-notes');
    });
    assert(direct && direct.getBoundingClientRect().height <= 96, 'expected a compact direct bus without notes');
    function checkCards() {
      finishMotion(byId('bus-app'));
      var previous;
      document.querySelectorAll('li.journey, .last-bus, #tomorrow-first').forEach(function (card) {
        if (!visible(card)) return;
        var box = card.getBoundingClientRect();
        if (previous) eq(box.top - previous.bottom, 8, 'card gap');
        previous = box;
        eq(getComputedStyle(card).padding, '8px', 'card inset');
        card.querySelectorAll(':scope > * + *, .journey > * + *').forEach(function (line) {
          eq(line.getBoundingClientRect().top, line.previousElementSibling.getBoundingClientRect().bottom,
            'extra gap before ' + line.textContent);
        });
        card.querySelectorAll('h2, p, .badge, .journey-notes li').forEach(function (line) {
          var px = line.matches('.wait') ? 18 : line.matches('h2, .journey-times') ? 16 : 14;
          eq(getComputedStyle(line).fontSize, px + 'px', line.textContent);
        });
      });
    }
    checkCards();
    app.showPage('timetable');
    checkCards();
    app.showPage('now');
    app.setClock(function () { return '22:30'; });
    assert(visible(byId('tomorrow-first')), 'tomorrow card');
    checkCards();
    app.applyFontSize('small');
    byId('tomorrow-first').querySelectorAll('h2, p, .badge').forEach(function (line) {
      assert(parseFloat(getComputedStyle(line).fontSize) >= 14, 'small text ' + line.textContent);
    });
  });

  test('ui: rounded corners', async function () {
    function radius(node, px) {
      var style = getComputedStyle(node);
      ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].forEach(function (corner) {
        var expected = node.matches('input') ? '12px 16px' : px + 'px';
        eq(style['border' + corner + 'Radius'], expected, (node.id || node.className) + ' ' + corner);
      });
    }
    function checkCorners() {
      var appBox = byId('bus-app').getBoundingClientRect();
      var left = byId('summary').getBoundingClientRect().left;
      document.querySelectorAll('button, input, .segments, .segment-mark, [role="option"], #map-frame, ' +
        'li.journey, .last-bus, #tomorrow-first, dialog, .badge').forEach(function (node) {
        if (!visible(node)) return;
        var card = node.matches('li.journey, .last-bus, #tomorrow-first');
        if (card || node.matches('#map-frame, [role="option"]')) {
          var rect = node.getBoundingClientRect();
          eq(rect.left - appBox.left, 8, 'left inset');
          eq(appBox.right - rect.right, 8, 'right inset');
        }
        if (card) node.querySelectorAll('h2, p, .journey-notes li').forEach(function (line) {
          eq(line.getBoundingClientRect().left, left, 'card text inset');
        });
        if (node.matches('.badge')) radius(node, 999);
        else if (node.matches('.segments button, .segment-mark')) radius(node, 11);
        else radius(node, card || node.matches('dialog') ? 16 : 12);
      });
    }
    checkLayouts(checkCorners);
    byId('settings').close();
    app.showPage('now');
    app.setClock(function () { return '22:30'; });
    checkCorners();
    await openMap();
    var frame = byId('map-frame');
    eq(getComputedStyle(frame).overflow, 'hidden', 'clip map corners');
    // The SDK double records overlays without mounting them.
    var label = kakao.overlays.filter(onMap)[0].options.content.querySelector('.map-label');
    byId('bus-map').appendChild(label);
    try { radius(label, 12); } finally { label.remove(); }
    byId('map-full').click();
    radius(frame, 0);
    sizes.forEach(function (size) {
      app.applyFontSize(size);
      checkFullMap();
    });
    await waitForBack(function () { byId('map-full').click(); });
    radius(frame, 12);
  });

  test('ui: no emoji in any screen', async function () {
    var forbidden = /[\u2190-\u2BFF\uFE0F\u{1F000}-\u{1FAFF}]/u;
    var root = byId('bus-app');
    function scan(screen) {
      function check(text) {
        var match = text.match(forbidden);
        assert(!match, screen + ' contains ' + match);
      }
      check(document.title);
      check(root.innerText);
      root.querySelectorAll('[aria-label], [placeholder], input').forEach(function (node) {
        check(node.getAttribute('aria-label') || '');
        check(node.getAttribute('placeholder') || '');
        if (node.matches('input')) check(node.value);
      });
      // The SDK double keeps overlays outside the document.
      if (visible(byId('map'))) kakao.overlays.filter(onMap).forEach(function (layer) {
        check(layer.options.content.textContent);
        check(layer.options.content.getAttribute('aria-label') || '');
      });
    }
    app.setStops('남해공용터미널', '수산');
    checkPage('now');
    scan('now');
    toggle().click();
    assert(visible(byId('planner')), 'collapsed planner');
    scan('planner');
    toggle().click();
    byId('open-settings').click();
    assert(visible(byId('settings')), 'closed settings');
    scan('settings');
    byId('close-settings').click();
    app.showPage('timetable');
    checkPage('timetable');
    scan('timetable');
    await openMap();
    checkPage('map');
    scan('map');
    byId('map-full').click();
    assert(byId('map-frame').classList.contains('is-full'), 'map did not expand');
    scan('large map');
    await waitForBack(function () { byId('map-full').click(); });
    app.setClock(function () { return '22:30'; });
    app.showPage('now');
    assert(visible(byId('tomorrow-first')), 'expected tomorrow after last bus');
    scan('after last bus');
    app.setStops('가천다랭이', '부두주차장');
    scan('no route now');
    app.showPage('timetable');
    scan('no route timetable');
  });

  function checkIcon(host, name) {
    var icons = host.querySelectorAll('svg');
    eq(icons.length, 1, name + ' icon count');
    var svg = icons[0];
    assert(visible(svg) && svg.matches('svg[aria-hidden="true"]'), name + ' icon visibility');
    eq(host.firstChild, svg, name + ' icon first');
    var drawing = svg.cloneNode(true);
    drawing.classList.remove('play', 'busy');
    assert(drawing.isEqualNode(byId('ico-' + name).content.firstElementChild), 'wrong icon for ' + name);
  }

  function checkIconButton(button, label, name) {
    eq(button.getAttribute('aria-label'), label, 'button name');
    eq(button.textContent.trim(), '', label + ' has text');
    checkIcon(button, name);
    var rect = button.getBoundingClientRect();
    eq(rect.width, rect.height, label + ' square icon button');
    checkTapTarget(button);
  }

  test('ui: icon buttons', async function () {
    app.applyFontSize('largest');
    app.startup(pending);
    toggle().click();
    var locate = byId('locate-me');
    checkIconButton(locate, '내 위치에서 출발', 'place');
    eq(locate.getAttribute('aria-disabled'), 'true', 'locating');
    var pin = locate.querySelector('svg');
    eq(getComputedStyle(pin).stroke, getComputedStyle(byId('location-warning')).color, 'muted busy icon');
    app.locationFailed();
    assert(!locate.hasAttribute('aria-disabled'), 'retry still busy');
    eq(getComputedStyle(pin).stroke, getComputedStyle(byId('swap-stops')).color, 'retry icon colour');
    checkIconButton(byId('swap-stops'), '반대 방향', 'swap');
    eq(toggle().querySelector('svg'), null, 'change is a word button');
    eq(byId('time-now').textContent, '지금', 'now button');
    eq(byId('time-now').querySelector('svg'), null, 'now is a word button');
    checkIconButton(byId('open-settings'), '설정', 'settings');
    byId('open-settings').click();
    checkIconButton(byId('close-settings'), '설정 닫기', 'close');
    byId('close-settings').click();
    await openMap();
    mapButton('크게 보기').click();
    await waitForBack(function () { mapButton('지도 닫기').click(); });
    mapButton('크게 보기');
  });

  test('ui: spacing scale', function () {
    app.applyFontSize('normal');
    var allowed = ['0px', '8px', '16px', '24px'];
    var properties = ['row-gap', 'column-gap', 'padding-top', 'padding-right', 'padding-bottom',
      'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
    checkLayouts(function (page) {
      document.querySelectorAll('*').forEach(function (node) {
        if (node.closest('#bus-map') || !visible(node)) return;
        var style = getComputedStyle(node);
        properties.forEach(function (property) {
          var value = style.getPropertyValue(property);
          if (property.endsWith('-gap') && node.matches('.last-bus h2.with-ico')) {
            eq(value, 0.375 * parseFloat(style.fontSize) + 'px', 'icon heading ' + property);
            return;
          }
          if (property.endsWith('-gap') && value === 'normal') return;
          assert(allowed.includes(value), page + ' ' + (node.id || node.className || node.tagName) +
            ' ' + property + ' = ' + value);
        });
      });
    });
  });

  test('ui: suggestions show similar stops', function () {
    toggle().click();
    var input = byId('to-stop');
    var list = byId('to-suggest');
    typeStop(input, '상주');
    assert(list && visible(list), 'destination suggestions did not open');
    eq(input.getAttribute('role'), 'combobox', 'destination role');
    eq(input.getAttribute('aria-controls'), list.id, 'destination controls');
    eq(input.getAttribute('aria-expanded'), 'true', 'destination expanded');
    eq(list.getAttribute('role'), 'listbox', 'destination list role');
    var options = list.querySelectorAll('[role="option"]');
    assert(options.length >= 1 && options.length <= 6, 'option count ' + options.length);
    assert(options[0].firstElementChild.textContent.startsWith('상주'), 'first suggestion name');
    eq(options[0].lastElementChild.textContent, '상주·미조선', 'first suggestion lines');
    var left = byId('summary').getBoundingClientRect().left;
    eq(options[0].firstElementChild.getBoundingClientRect().left, left, 'stop name left edge');
    eq(options[0].lastElementChild.getBoundingClientRect().left -
      options[0].firstElementChild.getBoundingClientRect().right, 8, 'gap before route names');
    assert(list.getBoundingClientRect().top >= input.getBoundingClientRect().bottom, 'list above field');
    assert(byId('departure-time').getBoundingClientRect().top >= list.getBoundingClientRect().bottom,
      'list covers next line');
    byId('summary').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    eq(visible(list), false, 'outside press closes suggestions');
    eq(input.getAttribute('aria-expanded'), 'false', 'destination collapsed');
  });

  test('ui: suggestions use an ellipsis for long line lists', function () {
    toggle().click();
    typeStop(byId('to-stop'), '지');
    var row = byId('to-suggest').firstElementChild;
    eq(row.textContent, '지족 은점·미조선, 창선선', 'line names');
    assert(row.getBoundingClientRect().height <= 48, 'wrapped suggestion');
    ['남해전통시장', '남해공용터미널'].forEach(function (id) {
      typeStop(byId('to-stop'), id);
      var option = byId('to-suggest').firstElementChild;
      var lines = option.lastElementChild;
      var style = getComputedStyle(lines);
      eq(lines.textContent, timetableIndex.stopsById[id].lines.join(', '), 'all lines for ' + id);
      eq(style.overflowX, 'hidden', 'no line list scrollbar');
      eq(style.textOverflow, 'ellipsis', 'truncated line list');
      eq(style.whiteSpace, 'nowrap', 'one line');
      assert(lines.scrollWidth > lines.clientWidth && lines.clientWidth > 0, 'long line list for ' + id);
      assert(lines.getBoundingClientRect().top < option.firstElementChild.getBoundingClientRect().bottom,
        'line names below the stop');
      assert(lines.getBoundingClientRect().height < 42, 'line names wrapped');
    });
  });

  test('ui: compact suggestions', function () {
    app.applyFontSize('normal');
    toggle().click();
    var input = byId('to-stop');
    var list = byId('to-suggest');
    typeStop(input, '상가');
    var row = list.firstElementChild;
    var name = row.firstElementChild;
    var lines = row.lastElementChild;
    var box = row.getBoundingClientRect();
    eq(row.textContent, '상가 남면선', 'space between name and lines');
    assert(box.height >= 44 && box.height <= 48, 'short suggestion height ' + box.height);
    eq(getComputedStyle(row).padding, '8px', 'suggestion padding');
    eq(row.nextElementSibling.getBoundingClientRect().top - box.bottom, 8, 'suggestion row gap');
    eq(getComputedStyle(name).fontSize, '16px', 'stop name size');
    eq(getComputedStyle(name).fontWeight, '700', 'bold stop name');
    eq(getComputedStyle(lines).fontSize, '14px', 'line names size');
    eq(getComputedStyle(lines).color, getComputedStyle(byId('location-warning')).color, 'muted line names');
    app.applyFontSize('largest');
    ['남해', '삼동면사무소(030번)'].forEach(function (query) {
      typeStop(input, query);
      var expected = query === '남해' ? '남해공용터미널' : query;
      assert(list.textContent.includes(expected), 'missing ' + expected);
      assert(document.documentElement.scrollWidth <= document.documentElement.clientWidth, 'page overflow');
      list.querySelectorAll('[role="option"], strong').forEach(function (node) {
        assert(node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1,
          'clipped suggestion ' + node.textContent);
      });
      list.querySelectorAll('strong').forEach(function (name) {
        eq(getComputedStyle(name).fontSize, '22px', 'largest stop name');
        assert(name.getBoundingClientRect().right <= name.nextElementSibling.getBoundingClientRect().left,
          'line list covers ' + name.textContent);
      });
      list.querySelectorAll('.muted').forEach(function (lines) {
        assert(lines.scrollHeight <= lines.clientHeight + 1, 'clipped line height');
        if (lines.scrollWidth > lines.clientWidth) {
          eq(getComputedStyle(lines).textOverflow, 'ellipsis', 'only line names may be shortened');
        }
      });
    });
  });

  test('ui: composing input keeps suggestions', function () {
    toggle().click();
    var input = byId('to-stop');
    var list = byId('to-suggest');
    input.value = '남해공ㅇ';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    var options = list.querySelectorAll('[role="option"]');
    assert(visible(list) && options.length > 0, 'no options during composition');
    assert(!list.textContent.includes('비슷한 정류장이 없어요'), 'no-match message during composition');
    assert(options[0].firstElementChild.textContent.startsWith('남해공용터미널'), 'composing destination');
    input.value = '상주';
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    eq(list.querySelector('[role="option"]').firstElementChild.textContent, '상주', 'committed destination');
  });

  test('ui: pick suggestion', function () {
    app.setStops('남해공용터미널', '지족');
    toggle().click();
    var input = byId('to-stop');
    var list = byId('to-suggest');
    typeStop(input, '상 주');
    var before = byId('now').textContent;
    var first = list.querySelector('[role="option"]');
    var name = first.firstElementChild.textContent;
    first.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    assert(visible(list), 'press inside list closed it before click');
    first.click();
    eq(input.value, name, 'picked destination');
    eq(visible(list), false, 'list after pick');
    eq(byId('summary').textContent, '남해공용터미널 출발 · 상주 도착', 'picked summary');
    eq(localStorage.getItem(toKey), '상주', 'suggested destination saved');
    assert(byId('now').textContent !== before, 'current results did not change');
  });

  test('ui: keyboard suggestion', function () {
    app.setStops('지족', '상주');
    toggle().click();
    var input = byId('from-stop');
    var list = byId('from-suggest');
    input.focus();
    typeStop(input, '남해공용');
    assert(list && visible(list), 'origin suggestions did not open');
    eq(input.getAttribute('role'), 'combobox', 'origin role');
    eq(input.getAttribute('aria-controls'), list.id, 'origin controls');
    eq(list.getAttribute('role'), 'listbox', 'origin list role');
    var first = list.querySelector('[role="option"]');
    press(input, 'ArrowDown');
    eq(byId(input.getAttribute('aria-activedescendant')), first, 'active option');
    eq(first.getAttribute('aria-selected'), 'true', 'selected option');
    press(input, 'Enter');
    eq(input.value, '남해공용터미널', 'picked origin');
    eq(byId('summary').textContent, '남해공용터미널 출발 · 상주 도착', 'keyboard summary');
    eq(localStorage.getItem(fromKey), '남해공용터미널', 'suggested origin saved');
    eq(visible(list), false, 'list after Enter');
    typeStop(input, '대곡');
    press(input, 'ArrowDown');
    press(input, 'ArrowDown');
    eq(byId(input.getAttribute('aria-activedescendant')), list.children[1], 'moved down');
    press(input, 'ArrowUp');
    eq(byId(input.getAttribute('aria-activedescendant')), list.firstElementChild, 'moved back up');
    press(input, 'Escape');
    eq(visible(list), false, 'list after Escape');
    eq(input.getAttribute('aria-expanded'), 'false', 'origin collapsed');
    assert(!input.getAttribute('aria-activedescendant'), 'stale active option');
  });

  test('ui: no suggestion message', function () {
    toggle().click();
    var input = byId('to-stop');
    var list = byId('to-suggest');
    typeStop(input, 'ㅋㅋㅋㅋ');
    assert(visible(list), 'missing no-match message');
    eq(list.textContent, '비슷한 정류장이 없어요', 'no-match message');
    eq(list.querySelectorAll('[role="option"]').length, 0, 'no-match option count');
    press(input, 'ArrowDown');
    press(input, 'Enter');
    eq(input.value, 'ㅋㅋㅋㅋ', 'no-match text cannot be picked');
    assert(!input.getAttribute('aria-activedescendant'), 'active no-match message');
    typeStop(input, '');
    eq(visible(list), false, 'cleared field');
  });

  test('ui: no datalist', function () {
    eq(document.querySelector('datalist, input[list]'), null, 'native suggestions');
  });

  function currentCards() {
    var cards = document.querySelectorAll('#journey-list > li');
    assert(cards.length > 0 && cards.length <= 8, 'card count ' + cards.length);
    cards.forEach(function (card) {
      var wait = card.firstElementChild;
      assert(wait.classList.contains('wait') && visible(wait), 'expected a visible wait first');
      assert(!card.textContent.includes('NaN') && wait.textContent.trim() !== '남음', 'invalid wait');
    });
    return cards;
  }

  test('ui: wait text first', function () {
    app.setClock(function () { return '16:33'; });
    app.setStops('남해공용터미널', '상주');
    var card = currentCards()[0];
    var wait = card.firstElementChild.textContent;
    assert(/^(약 )?\d+분 남음$|^(약 )?\d+시간( \d+분)? 남음$|^곧 출발$/.test(wait), wait);
    eq(wait, '12분 남음', 'wait for 16:45');
    eq(card.children[1].textContent, '16:45 출발 · 17:14 도착', 'direct times');
    eq(card.children[2].textContent, '501 직행 · 29분', 'direct route');
    eq(byId('now').querySelector('#last-buses'), null, 'last buses under now');
  });

  test('ui: wait text one line', function () {
    app.applyFontSize('normal');
    app.setStops('남해공용터미널', '상주');
    currentCards().forEach(function (card) {
      var wait = card.querySelector('.wait');
      var style = getComputedStyle(wait);
      eq(style.fontSize, '18px', 'normal wait size');
      eq(style.whiteSpace, 'nowrap', 'wait wrapping');
      assert(wait.getBoundingClientRect().height <= parseFloat(style.lineHeight), wait.textContent);
    });
  });

  test('ui: left edge', function () {
    app.setStops('남해공용터미널', '상주');
    var card = currentCards()[0];
    var left = byId('summary').getBoundingClientRect().left;
    function checkLeft(node) {
      assert(visible(node) && Math.abs(node.getBoundingClientRect().left - left) <= 1, 'left ' + node.textContent);
      assert(['left', 'start'].includes(getComputedStyle(node).textAlign), 'alignment ' + node.textContent);
    }
    [byId('summary'), document.querySelector('[role="tablist"]'), card.querySelector('.wait'),
      card.querySelector('.journey-times'), card.querySelector('.journey-route')].forEach(checkLeft);
    app.showPage('timetable');
    document.querySelectorAll('#timetable h2, #timetable .journey-times, #timetable .journey-route').forEach(checkLeft);
  });

  test('ui: departed bus removed', function () {
    var time = '08:00';
    app.setClock(function () { return time; });
    app.setStops('남해공용터미널', '상주');
    var first = currentCards()[0].querySelector('.journey-times').textContent;
    time = engine.fmt(engine.toMin(first.slice(0, 5)) + 1);
    app.refresh();
    currentCards().forEach(function (card) {
      assert(card.querySelector('.journey-times').textContent !== first, 'departed ' + first);
    });
  });

  test('ui: edited time and estimates', function () {
    app.setStops('나비생태공원', '내산');
    var first = currentCards()[0];
    eq(first.querySelector('.journey-times').textContent, '약 08:46 출발 · 약 08:50 도착', 'estimated times');
    var estimates = first.querySelectorAll('.journey-times .estimated');
    eq(estimates.length, 2, 'estimated time styles');
    eq(estimates[0].textContent, '약 08:46', 'early departure');
    eq(estimates[1].textContent, '약 08:50', 'arrival');
    eq(first.querySelector('.wait').textContent, '약 46분 남음', 'estimated wait');
    assert(first.querySelector('.journey-route').textContent.endsWith('약 4분'), 'estimated duration');
    var time = byId('departure-time');
    time.value = '08:34';
    time.dispatchEvent(new Event('input', { bubbles: true }));
    app.refresh();
    eq(currentCards()[0].querySelector('.wait').textContent, '08:34 기준 약 12분', 'edited time');
    byId('time-now').click();
    eq(currentCards()[0].querySelector('.wait').textContent, '약 46분 남음', 'back to now');
  });

  test('ui: through ride changes its number at 지족', async function () {
    app.setClock(function () { return '12:20'; });
    app.setStops('대방사거리', '남해공용터미널');
    var card = currentCards()[0];
    var lines = card.querySelectorAll('.journey-route');
    eq(lines[0].textContent, '802 직행 · 51분', 'through duration');
    eq(lines[1].textContent, '700 지족부터 번호만 바뀌어요. 계속 타세요', 'new number');
    eq(lines[1].querySelector('.badge').textContent, '700', 'second badge');
    assert(!/환승|대기/.test(card.textContent), 'stay on board');
    eq(card.querySelector('.journey-notes'), null, 'no repeated notes or empty list');
    assert(byId('last-outbound').textContent.includes('700 지족부터 번호만 바뀌어요. 계속 타세요'), 'last direct');
    await openMap();
    var paths = kakao.lines.filter(onMap).map(function (line) { return line.options.path; });
    eq(paths.length, 2, 'both through legs');
    assert(atStop(paths[0][paths[0].length - 1], '지족') && atStop(paths[1][0], '지족'), 'connected lines');
  });

  test('ui: through ride keeps an unrelated note on the same pattern', function () {
    var notes = window.NAMHAE_DATA.timetables.meta.notes;
    var extra = { pattern: '802-in-1220', stop: null, text: '대방사거리에서 출발해요.' };
    notes.push(extra);
    try {
      app.setClock(function () { return '12:20'; });
      app.setStops('대방사거리', '남해공용터미널');
      var items = currentCards()[0].querySelectorAll('.journey-notes li');
      eq(items.length, 1, 'only unflagged note remains');
      eq(items[0].textContent, extra.text, 'unflagged note');
    } finally {
      notes.pop();
    }
  });

  test('ui: real transfer at 지족 never tells the rider to stay on board', function () {
    app.setClock(function () { return '12:20'; });
    app.setStops('대방사거리', '가인포');
    var card = currentCards()[0];
    assert(card.querySelector('.journey-times').textContent.startsWith('12:20 출발'), '12:20 departure');
    assert(card.textContent.includes('지족 환승'), 'change at 지족');
    eq(card.querySelectorAll('.badge')[1].textContent, '601', 'next bus');
    assert(!card.textContent.includes('갈아타지 않아도 돼요'), 'misleading number-change note');
  });

  test('ui: transfer lines and notes', function () {
    app.setStops('남해공용터미널', '수산');
    var lines = currentCards()[0].querySelectorAll('.journey-route');
    eq(lines.length, 2, 'transfer lines');
    eq(lines[0].textContent, '603 지족 환승 · 08:23 도착', 'first leg');
    eq(lines[1].textContent, '194 08:30 출발 · 7분 대기 · 총 35분', 'second leg');
    app.setStops('남해공용터미널', '지족');
    var card = Array.from(currentCards()).find(function (row) { return row.querySelector('.badge').textContent === '700'; });
    assert(card.lastElementChild.matches('.journey-notes'), 'through ride note should follow route');
    eq(card.lastElementChild.textContent, '지족에서 802번으로 바뀌어 창선으로 가요. 갈아타지 않아도 돼요.', 'through ride note');
  });

  test('ui: short words', function () {
    eq(document.title, '남해 버스', 'page title');
    localStorage.removeItem(fromKey);
    localStorage.removeItem(toKey);
    app.startup(timedOut);
    eq(byId('summary').textContent, '출발지 선택 · 도착지 선택', 'empty stops');
    eq(byId('from-stop').placeholder, '정류장 이름', 'origin placeholder');
    eq(byId('to-stop').placeholder, '정류장 이름', 'destination placeholder');
    eq(byId('from-stop').labels[0].textContent, '출발', 'origin label');
    eq(byId('to-stop').labels[0].textContent, '도착', 'destination label');
    eq(byId('departure-time').labels[0].textContent, '시각', 'time label');
    app.setStops('남해공용터미널', '상주');
    var cards = currentCards();
    eq(byId('result-count').textContent, cards.length + '개', 'count');
    eq(cards[0].querySelector('.journey-times').textContent, '08:30 출발 · 08:59 도착', 'direct times');
    eq(cards[0].querySelector('.journey-route').textContent, '501 직행 · 29분', 'direct route');
    app.setStops('남해공용터미널', '수산');
    var transfer = currentCards()[1];
    eq(transfer.querySelector('.journey-times').textContent, '09:30 출발 · 10:25 도착', 'transfer times');
    var lines = transfer.querySelectorAll('.journey-route');
    eq(lines.length, 2, 'transfer rows');
    eq(lines[0].textContent, '601 지족 환승 · 10:00 도착', 'transfer stop');
    eq(lines[1].textContent, '801 10:20 출발 · 20분 대기 · 총 55분', 'transfer wait and total');
    app.showPage('timetable');
    eq(byId('last-outbound').querySelector('h2').textContent, '막차', 'last title');
    eq(byId('last-return').querySelector('h2').textContent, '돌아오는 막차', 'return title');
    eq(byId('last-outbound').querySelector('.muted').textContent, '남해공용터미널 출발 · 수산 도착', 'outbound stops');
    eq(byId('last-return').querySelector('.muted').textContent, '수산 출발 · 남해공용터미널 도착', 'return stops');
    app.setStops('나비생태공원', '내산');
    eq(byId('last-outbound').querySelector('.early-warning').textContent, '일찍 나가세요', 'estimated last bus');
    var time = byId('departure-time');
    time.value = '';
    time.dispatchEvent(new Event('input', { bubbles: true }));
    eq(byId('timetable-status').textContent, '출발 시각을 골라 주세요', 'missing time');
    byId('time-now').click();
    byId('open-settings').click();
    var sources = byId('settings').querySelector('.sources');
    eq(sources.querySelector('h2').textContent, '안내', 'settings heading');
    eq(sources.querySelector('p').textContent, '계절마다 시간이 바뀔 수 있어요 · 문의 남흥여객 055-863-3506', 'season and contact');
    eq(byId('all-notes').previousElementSibling.textContent,
      '‘약’은 계산한 시각이에요. ‘약’ 출발은 2분 일찍 보여 줘요. 실시간 정보가 아니에요.', 'estimate explanation');
  });

  function luminance(rgb) {
    var linear = rgb.match(/\d+/g).map(function (channel) {
      var c = Number(channel) / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  }

  function checkContrast(node, background) {
    var bg = luminance(getComputedStyle(background).backgroundColor);
    var fg = luminance(getComputedStyle(node).color);
    var contrast = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
    assert(visible(node) && contrast >= 4.5, node.textContent + ' contrast ' + contrast);
  }

  test('ui: badge contrast', function () {
    ['상주', '수산', '지족'].forEach(function (id) {
      app.setStops('남해공용터미널', id);
      currentCards().forEach(function (card) {
        var badges = card.querySelectorAll('.badge');
        assert(badges.length > 0 && badges.length === card.querySelectorAll('.journey-route').length,
          'missing route badge');
        badges.forEach(function (badge) { checkContrast(badge, badge); });
      });
    });
  });

  test('ui: green badge fallback', function () {
    app.setStops('남해공용터미널', '상주');
    var badge = currentCards()[0].querySelector('.badge');
    eq(badge.textContent, '501', 'green route');
    eq(getComputedStyle(badge).backgroundColor, 'rgb(0, 154, 68)', '501 pattern color');
    eq(getComputedStyle(badge).color, 'rgb(0, 0, 0)', '501 fallback ink');
  });

  test('ui: after last bus', function () {
    app.setClock(function () { return '22:30'; });
    app.setStops('남해공용터미널', '상주');
    eq(byId('journey-list').children.length, 0, 'remaining buses');
    assert(visible(byId('result-status')), 'last bus status hidden');
    eq(byId('result-status').textContent, '오늘 막차가 지났어요', 'last bus status');
    assert(visible(byId('tomorrow-first')) && byId('tomorrow-first').querySelector('.journey-times'), 'tomorrow');
    eq(byId('tomorrow-first').querySelector('.wait'), null, 'no negative wait for tomorrow');
  });

  test('ui: unchanged live messages are silent on refresh', function () {
    var observer = new MutationObserver(function () {});
    var summary = byId('results-summary');
    function silentRefresh() {
      [summary, byId('timetable-status')].forEach(function (node) {
        observer.observe(node, { childList: true, characterData: true, attributes: true, subtree: true });
      });
      app.refresh();
      var changes = observer.takeRecords();
      observer.disconnect();
      eq(changes.length, 0, 'live region mutations for ' + summary.textContent);
    }
    app.setStops('남해공용터미널', '상주');
    silentRefresh();
    app.setClock(function () { return '23:00'; });
    assert(summary.textContent.includes('내일 첫차'), 'tomorrow summary');
    silentRefresh();
    app.setStops('가천다랭이', '부두주차장');
    eq(summary.textContent, '환승 1번으로는 갈 수 없어요 남해공용터미널이나 지족까지 먼저 찾아보세요', 'spoken help');
    silentRefresh();
    app.setStops('상주', '상주');
    silentRefresh();
  });

  test('ui: no-route help on both screens', function () {
    app.setStops('가천다랭이', '부두주차장');
    ['now', 'timetable'].forEach(function (page) {
      app.showPage(page);
      var status = byId(page === 'now' ? 'result-status' : 'timetable-status');
      assert(visible(status) && byId(page).contains(status), page + ' missing status');
      eq(status.textContent, '환승 1번으로는 갈 수 없어요 남해공용터미널이나 지족까지 먼저 찾아보세요', page + ' help');
      assert(visible(status.querySelector('.notice')), page + ' hidden help');
    });
  });

  var timetableIndex = engine.buildIndex(window.NAMHAE_DATA.timetables, stops);

  function noonTimetable() {
    app.setClock(function () { return '12:00'; });
    app.setStops('남해공용터미널', '가천다랭이');
    app.showPage('timetable');
    return Array.from(byId('timetable-list').children);
  }

  test('ui: timetable lists whole day', function () {
    var rows = noonTimetable();
    var day = engine.dayJourneys(timetableIndex, '남해공용터미널', '가천다랭이');
    eq(rows.length, day.length, 'whole day');
    rows.forEach(function (row, i) {
      var times = row.firstElementChild;
      assert(visible(times) && times.matches('.journey-times'), 'times first');
      eq(times.textContent.replace(/^다음 버스 /, ''), engine.displayDep(day[i].dep).text + ' 출발 · ' +
        engine.fmt(day[i].arr.min) + ' 도착', 'times at row ' + i);
      eq(row.querySelector('.wait'), null, 'no wait in timetable');
    });
    eq(rows[0].firstElementChild.textContent, '06:20 출발 · 06:56 도착', 'first boarding');
    eq(rows[0].querySelector('.badge').textContent, '408', 'first route');
  });

  test('ui: information icons', function () {
    var rows = noonTimetable();
    var next = rows.find(function (row) { return !row.classList.contains('past'); });
    var times = next.querySelector('.journey-times');
    eq(byId('timetable-list').querySelectorAll('svg').length, 1, 'only the next bus has an icon');
    checkIcon(times, 'bus');
    var label = times.querySelector('.visually-hidden');
    eq(label.textContent, '다음 버스', 'readable next bus');
    assert(visible(label) && !label.closest('[aria-hidden="true"]'), 'next bus hidden from screen readers');
    eq((byId('timetable-list').textContent.match(/다음 버스/g) || []).length, 1, 'one next bus label');
    checkIcon(byId('last-outbound').querySelector('h2'), 'last');
    checkIcon(byId('last-return').querySelector('h2'), 'return');
  });

  test('ui: past rows dimmed and next marked', function () {
    var rows = noonTimetable();
    var root = document.documentElement;
    var theme = root.dataset.theme;
    rows.forEach(function (row) {
      var departure = row.firstElementChild.textContent.replace(/^다음 버스 /, '').slice(0, 5);
      eq(row.classList.contains('past'), departure < '12:00', 'past at ' + departure);
    });
    var next = rows.find(function (row) { return !row.classList.contains('past'); });
    eq((byId('timetable-list').textContent.match(/다음 버스/g) || []).length, 1, 'next marker count');
    eq(next.firstElementChild.textContent, '다음 버스 12:25 출발 · 13:24 도착', 'first non-past times');
    try {
      ['light', 'dark'].forEach(function (mode) {
        root.dataset.theme = mode;
        var muted = getComputedStyle(byId('last-outbound').querySelector('.muted')).color;
        rows.filter(function (row) { return row.classList.contains('past'); }).forEach(function (row) {
          row.querySelectorAll('*').forEach(function (node) {
            if (node.matches('.badge')) checkContrast(node, node);
            else {
              eq(getComputedStyle(node).color, muted, mode + ' past ' + node.textContent);
              checkContrast(node, row);
            }
          });
        });
      });
    } finally {
      if (theme === undefined) delete root.dataset.theme;
      else root.dataset.theme = theme;
    }
  });

  test('ui: transfer rows labelled', function () {
    app.setStops('가천다랭이', '상주');
    app.showPage('timetable');
    var day = engine.dayJourneys(timetableIndex, '가천다랭이', '상주');
    var rows = byId('timetable-list').children;
    assert(day.length > 0 && rows.length === day.length, 'missing transfer journeys');
    day.forEach(function (journey, i) {
      var name = timetableIndex.stopsById[journey.legs[0].to.stop].name;
      var lines = rows[i].querySelectorAll('.journey-route');
      eq(lines.length, 2, 'legs at row ' + i);
      var first = journey.legs[0], second = journey.legs[1];
      eq(lines[0].textContent, first.route + ' ' + name + ' 환승 · ' + engine.fmt(first.to.min) + ' 도착',
        'transfer at row ' + i);
      eq(lines[1].textContent, second.route + ' ' + engine.fmt(second.from.min) + ' 출발 · ' +
        (second.from.min - first.to.min) + '분 대기 · 총 ' + (journey.arr.min - journey.dep.min) + '분',
        'second leg at row ' + i);
    });
  });

  test('ui: last buses on timetable', function () {
    noonTimetable();
    var last = byId('last-buses');
    assert(visible(last) && byId('timetable').contains(last), 'last buses hidden or misplaced');
    eq(last.previousElementSibling, byId('timetable-list'), 'last buses below list');
    eq(byId('now').querySelector('#last-buses'), null, 'last buses under now');
    eq(byId('last-outbound').querySelector('.journey-times').textContent, '20:15 출발 · 21:05 도착', 'last outbound');
    eq(byId('last-return').querySelector('.journey-times').textContent, '20:40 출발 · 21:10 도착', 'last return');
    app.setStops('상주', '상주');
    eq(byId('timetable-list').children.length, 0, 'stale timetable');
    assert(!visible(last), 'stale last buses');
  });

  test('ui: timetable shows the chosen time only with a list', function () {
    noonTimetable();
    var label = byId('timetable').querySelector('h2').nextElementSibling;
    assert(!visible(label), 'current time label');
    typeStop(byId('departure-time'), '07:00');
    eq(label.textContent, '07:00 기준', 'manual time');
    assert(visible(label) && label.classList.contains('muted'), 'visible muted time');
    app.setStops('가천다랭이', '부두주차장');
    assert(!visible(label), 'no buses listed');
    app.setStops('남해공용터미널', '상주');
    assert(visible(label), 'time remains set');
    byId('time-now').click();
    assert(!visible(label), 'back to now');
  });

  test('ui: timetable follows shown departure and edited time', function () {
    noonTimetable();
    app.setStops('나비생태공원', '내산');
    var list = byId('timetable-list');
    var time = byId('departure-time');
    time.value = '08:46';
    time.dispatchEvent(new Event('input', { bubbles: true }));
    eq(list.children[1].firstElementChild.textContent, '다음 버스 약 08:46 출발 · 약 08:50 도착', 'at shown minute');
    assert(!list.children[1].classList.contains('past'), 'equal departure marked past');
    time.value = '08:47';
    time.dispatchEvent(new Event('change', { bubbles: true }));
    assert(list.children[1].classList.contains('past'), 'shown departure has passed');
    eq(list.children[2].firstElementChild.textContent, '다음 버스 약 10:42 출발 · 약 10:46 도착', 'next estimate');
    byId('time-now').click();
    eq(list.children[4].firstElementChild.textContent, '다음 버스 약 13:43 출발 · 약 13:47 도착', 'back to noon');
    app.setClock(function () { return '22:30'; });
    eq(list.querySelectorAll('.past').length, 8, 'all departures retained');
    assert(!list.textContent.includes('다음 버스'), 'unexpected next bus');
    eq(list.querySelector('svg'), null, 'unexpected next bus icon');
    var status = byId('timetable-status');
    assert(visible(status) && visible(list) && visible(list.firstElementChild), 'status or first departure hidden');
    assert(status.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING, 'status must precede timetable');
    assert(status.getBoundingClientRect().bottom <= list.getBoundingClientRect().top, 'status above timetable');
    eq(status.textContent, '오늘 막차가 지났어요', 'timetable after last bus');
  });

  test('ui: after load recentres the timetable unless the rider interacted', function () {
    var original = Element.prototype.scrollIntoView;
    var calls = [];
    Element.prototype.scrollIntoView = function (options) {
      calls.push({ row: this, block: options.block, status: byId('timetable-status').textContent });
    };
    try {
      app.setClock(function () { return '12:00'; });
      localStorage.setItem(fromKey, '남해공용터미널');
      localStorage.setItem(toKey, '가천다랭이');
      history.replaceState(null, '', '#timetable');
      app.startup(pending);
      app.afterLoad();
      eq(calls.length, 0, 'wait for location');
      app.locationFailed();
      eq(calls.length, 1, 'pending scroll');
      eq(calls[0].status, '', 'remove locating status before centring');
      calls.length = 0;
      app.startup(pending);
      app.useLocation({ lat: 37.5665, lng: 126.978 });
      assert(visible(byId('planner')) && visible(byId('location-warning')), 'far location opens planner');
      assert(byId('timetable-list').querySelector('.journey:not(.past)'), 'saved route has a next bus');
      app.afterLoad();
      eq(calls.length, 0, 'keep the open planner and warning in view');
      app.startup(timedOut);
      assert(byId('planner').hidden, 'saved route closes planner');
      calls.length = 0;
      app.afterLoad();
      eq(calls.length, 1, 'restore after fragment scroll');
      eq(calls[0].row, byId('timetable-list').querySelector('.journey:not(.past)'), 'next bus');
      eq(calls[0].block, 'center', 'placement');
      ['touchstart', 'pointerdown', 'click', 'wheel', 'keydown'].forEach(function (type) {
        app.startup(timedOut);
        calls.length = 0;
        document.dispatchEvent(new Event(type, { bubbles: true }));
        app.afterLoad();
        eq(calls.length, 0, 'leave position after ' + type);
      });
      history.replaceState(null, '', '#now');
      app.startup(timedOut);
      app.afterLoad();
      eq(calls.length, 0, 'other page');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  test('ui: timetable scrolls on open', function () {
    var original = Element.prototype.scrollIntoView;
    var scrolled = [];
    Element.prototype.scrollIntoView = function () { scrolled.push(this); };
    try {
      app.setClock(function () { return '12:00'; });
      app.setStops('남해공용터미널', '가천다랭이');
      app.refresh();
      eq(scrolled.length, 0, 'scroll while hidden');
      app.showPage('timetable');
      eq(scrolled[0], byId('timetable-list').querySelector('.journey:not(.past)'), 'scroll target');
      app.refresh();
      eq(scrolled.length, 1, 'refresh disturbed the reader');
      app.showPage('now');
      app.startup(pending);
      app.showPage('timetable');
      eq(scrolled.length, 1, 'scroll while locating');
      app.locationFailed();
      eq(scrolled[1], byId('timetable-list').querySelector('.journey:not(.past)'), 'saved pair after location');
      eq(scrolled.length, 2, 'scroll once after location');
      app.showPage('now');
      localStorage.removeItem(fromKey);
      app.startup(pending);
      app.showPage('timetable');
      app.locationFailed();
      byId('from-stop').focus();
      typeStop(byId('from-stop'), '남해공용터미널');
      eq(scrolled.length, 2, 'scroll while entering a missing departure');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  test('ui: location on open', function () {
    localStorage.setItem(fromKey, '이동');
    localStorage.removeItem(toKey);
    var calls = [];
    app.startup({ geolocation: { getCurrentPosition: function (ok, fail, options) {
      calls.push(options);
      ok({ coords: { latitude: sangju.lat, longitude: sangju.lng } });
    } } });
    eq(calls.length, 1, 'location requests');
    eq(calls[0].timeout, 8000, 'location timeout');
    eq(calls[0].maximumAge, 60000, 'location cache');
    eq(calls[0].enableHighAccuracy, true, 'high accuracy on open');
    eq(byId('from-stop').value, '상주', 'near origin');
    eq(byId('summary').textContent, '상주(약 10m) 출발 · 도착지 선택', 'distance summary');
    eq(localStorage.getItem(fromKey), '이동', 'manual origin preserved');
    eq(byId('result-status').textContent, '도착지를 골라 주세요', 'missing destination');
    assert(visible(byId('planner')), 'missing destination requires planner');
    app.setStops('상주', '이동');
    eq(byId('summary').textContent, '상주 출발 · 이동 도착', 'manual choice drops distance');
    eq(localStorage.getItem(fromKey), '상주', 'manual origin saved');
  });

  test('ui: a rough position fails and the locate button requests a fresh fix', function () {
    var calls = [];
    localStorage.setItem(fromKey, '이동');
    localStorage.removeItem(toKey);
    app.startup({ geolocation: { getCurrentPosition: function (ok, fail, options) {
      calls.push({ ok: ok, options: options });
    } } });
    function answer(accuracy) {
      var point = position(sangju);
      point.coords.accuracy = accuracy;
      calls[calls.length - 1].ok(point);
    }
    answer(1001);
    eq(byId('from-stop').value, '이동', 'rough opening fallback');
    var button = byId('locate-me');
    assert(visible(button) && !button.hasAttribute('aria-disabled'), 'rough position disabled retry');
    button.click();
    var options = calls[1].options;
    eq(options.enableHighAccuracy, true, 'high accuracy on press');
    eq(options.timeout, 8000, 'press timeout');
    eq(options.maximumAge, 0, 'no cached position on press');
    answer(1001);
    eq(byId('location-warning').textContent, failureMessage, 'rough retry wording');
    [1000, NaN, Infinity].forEach(function (accuracy) {
      app.setStops('이동', '지족');
      if (byId('planner').hidden) toggle().click();
      button.click();
      answer(accuracy);
      eq(byId('from-stop').value, '상주', 'accepted accuracy ' + accuracy);
    });
  });

  test('ui: far location warns', function () {
    app.setStops('이동', '남해공용터미널');
    var seoul = { lat: 37.5665, lng: 126.978 };
    var distance = engine.formatDistance(engine.nearestStop(stops, seoul).km);
    app.useLocation(seoul);
    var warning = byId('location-warning');
    eq(byId('summary').nextElementSibling, warning, 'warning below summary');
    eq(warning.textContent, '가까운 정류장이 멀어요(' + distance + '). 직접 골라 주세요', 'warning');
    eq(byId('from-stop').value, '이동', 'far origin unchanged');
    assert(visible(warning) && visible(byId('planner')), 'far warning and planner');
    app.useLocation(sangju);
    eq(visible(warning), false, 'near location clears warning');
    app.useLocation(seoul);
    app.setStops('이동', '상주');
    eq(visible(warning), false, 'manual departure clears warning');
  });

  test('ui: location denied falls back', function () {
    localStorage.setItem(fromKey, '이동');
    app.startup(denied);
    eq(byId('from-stop').value, '이동', 'stored origin');
    eq(byId('locate-me').hidden, true, 'failure hides locate');
    localStorage.removeItem(fromKey);
    app.startup(denied);
    eq(byId('from-stop').value, '', 'missing origin');
    assert(visible(byId('planner')) && visible(byId('result-status')), 'missing origin planner and prompt');
    eq(toggle().getAttribute('aria-expanded'), 'true', 'expanded after failure');
    eq(byId('result-status').textContent, '출발지를 골라 주세요', 'origin prompt');
    var respond;
    app.startup({ geolocation: { getCurrentPosition: function (ok) { respond = ok; } } });
    eq(byId('locate-me').hidden, true, 'retry must keep locate hidden');
    app.setStops('이동', '상주');
    respond({ coords: { latitude: sangju.lat, longitude: sangju.lng } });
    eq(byId('from-stop').value, '이동', 'late location overwrote direct choice');
  });

  test('ui: destination remembered', function () {
    ['상주', '가천다랭이', '미조·사항', '이동'].forEach(function (id) { app.setStops('남해공용터미널', id); });
    var recent = ['이동', '미조·사항', '가천다랭이'];
    eq(localStorage.getItem(recentKey), JSON.stringify(recent), 'latest three ids');
    toggle().click();
    var buttons = document.querySelectorAll('#to-field #recent-to button');
    eq(JSON.stringify(Array.from(buttons, function (b) { return b.textContent; })), JSON.stringify(recent), 'recent names');
    assert(visible(buttons[0]), 'recent buttons hidden');
    app.startup(denied);
    eq(byId('to-stop').value, '이동', 'restored destination');
    if (byId('planner').hidden) toggle().click();
    byId('recent-to').children[2].click();
    eq(byId('to-stop').value, '가천다랭이', 'recent destination picked');
    eq(localStorage.getItem(recentKey), JSON.stringify(['가천다랭이', '이동', '미조·사항']), 'move to front');
    byId('swap-stops').click();
    eq(localStorage.getItem(fromKey), '가천다랭이', 'swap origin');
    eq(localStorage.getItem(toKey), '남해공용터미널', 'swap destination');
    eq(localStorage.getItem(recentKey), JSON.stringify(['남해공용터미널', '가천다랭이', '이동']), 'swap history');
  });

  test('ui: approximate stops are for the map only', function () {
    var approx = '삼동면사무소(030번)';
    app.useLocation(timetableIndex.stopsById[approx]);
    eq(byId('from-stop').value, '지족', 'nearest known stop');
    app.setStops('상주', '지족');
    assert(byId('directions').hasAttribute('href'), 'known departure link');
    app.setStops(approx, '상주');
    assert(byId('directions').hidden && !byId('directions').hasAttribute('href'), 'approximate departure link');
    eq(byId('selection-notice').textContent, approx + ': 정확한 위치를 아직 몰라요', 'approximate origin');
    app.setStops('미조·사항', '상가');
    eq(byId('selection-notice').textContent,
      '미조·사항: 위치를 아직 몰라요 상가: 정확한 위치를 아직 몰라요', 'both kinds of uncertainty');
  });

  test('ui: selection notice outside planner', function () {
    app.setStops('남해공용터미널', '미조·사항');
    assert(byId('planner').hidden && visible(byId('selection-notice')), 'unlocated stop notice hidden');
    eq(byId('selection-notice').textContent, '미조·사항: 위치를 아직 몰라요', 'unlocated stop');
    app.setStops('미조·사항', '고잔');
    eq(byId('selection-notice').textContent, '미조·사항, 고잔: 위치를 아직 몰라요', 'two unlocated stops');
    app.setStops('상가', '삼동면사무소(030번)');
    eq(byId('selection-notice').textContent, '상가, 삼동면사무소(030번): 정확한 위치를 아직 몰라요', 'two approximate stops');
    app.setStops('남해공용터미널', '상주');
    eq(visible(byId('selection-notice')), false, 'stale unlocated stop notice');
  });

  test('ui: kakao link', function () {
    app.setStops('상주', '남해공용터미널');
    toggle().click();
    var link = byId('directions');
    assert(visible(link) && byId('planner').contains(link), 'missing directions');
    eq(link.textContent, '카카오맵 길 찾기', 'directions label');
    eq(link.href, engine.kakaoDirectionsUrl(sangju), 'directions href');
    eq(link.target, '_blank', 'directions target');
    eq(link.rel, 'noopener', 'directions rel');
  });

  test('ui: location timeout keeps the button', function () {
    localStorage.removeItem(fromKey);
    var button = byId('locate-me');
    app.startup(timedOut);
    assert(visible(button) && !button.disabled, 'timeout disabled retry');
    app.startup(failedLocation(2));
    assert(visible(button) && !button.disabled, 'position unavailable disabled retry');
    app.locationFailed();
    assert(visible(button) && !button.disabled, 'unspecified failure disabled retry');
    app.startup(denied);
    eq(button.hidden, true, 'permission denied');
    app.startup(timedOut);
    eq(button.hidden, true, 'timeout after denial');
    eq(byId('location-warning').textContent, failureMessage, 'no saved origin');
  });

  test('ui: failed retry keeps departure', function () {
    localStorage.setItem(fromKey, '지족');
    localStorage.setItem(toKey, '이동');
    app.startup(timedOut);
    eq(byId('from-stop').value, '지족', 'initial fallback');
    eq(visible(byId('location-warning')), false, 'silent fallback');
    app.useLocation(sangju);
    toggle().click();
    var button = byId('locate-me');
    assert(visible(button) && !button.disabled, 'retry unavailable');
    button.click();
    eq(byId('summary').textContent, '상주(약 10m) 출발 · 이동 도착', 'retry replaced located origin');
    eq(localStorage.getItem(fromKey), '지족', 'retry changed saved origin');
    eq(byId('location-warning').textContent, failureMessage, 'failed retry notice');
    assert(visible(byId('location-warning')) && visible(button) && !button.disabled, 'retry or notice hidden');
    app.setStops('상주', '이동');
    eq(visible(byId('location-warning')), false, 'direct choice clears failure');
    toggle().click();
    localStorage.setItem(fromKey, '지족');
    app.locationFailed({ code: 2 });
    eq(byId('summary').textContent, '상주 출발 · 이동 도착', 'retry replaced manual origin');
    assert(byId('planner').hidden && visible(byId('location-warning')), 'failure reopened a complete route');
  });

  test('ui: pressing a suggestion keeps the field', function () {
    function pressChoice(node) {
      node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      var down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      node.dispatchEvent(down);
      assert(down.defaultPrevented, 'uncanceled press on ' + node.textContent);
      node.click();
    }
    localStorage.removeItem(recentKey);
    app.startup(timedOut);
    app.setStops('남해공용터미널', '지족');
    toggle().click();
    var input = byId('to-stop');
    input.focus();
    typeStop(input, '상주');
    var option = Array.from(byId('to-suggest').children).find(function (item) {
      return item.firstElementChild.textContent === '상주해수욕장';
    });
    pressChoice(option);
    var recent = JSON.parse(localStorage.getItem(recentKey));
    eq(recent[0], '상주해수욕장', 'actual pick');
    assert(!recent.includes('상주'), 'typed prefix saved as a pick');
    typeStop(input, '상주');
    pressChoice(byId('recent-to').children[1]);
    eq(input.value, '지족', 'recent button pick');
    eq(localStorage.getItem(recentKey), JSON.stringify(['지족', '상주해수욕장']), 'recent pick history');
    typeStop(input, '상주');
    input.dispatchEvent(new Event('change', { bubbles: true }));
    eq(localStorage.getItem(toKey), '상주', 'ordinary change still saves a full name');
    var from = byId('from-stop');
    from.focus();
    typeStop(from, '이동');
    pressChoice(byId('from-suggest').firstElementChild);
    eq(localStorage.getItem(fromKey), '이동', 'origin suggestion');
  });

  test('ui: planner opens and closes by itself', function () {
    localStorage.removeItem(fromKey);
    localStorage.removeItem(toKey);
    app.startup(timedOut);
    var planner = byId('planner');
    assert(visible(planner), 'empty stops require planner');
    var from = byId('from-stop');
    var to = byId('to-stop');
    from.focus();
    typeStop(from, '이동');
    byId('from-suggest').firstElementChild.click();
    assert(visible(planner), 'still missing destination');
    to.focus();
    typeStop(to, '상주');
    assert(visible(planner) && visible(byId('to-suggest')), 'typing closed planner');
    byId('to-suggest').firstElementChild.click();
    assert(planner.hidden, 'automatic planner did not close after pick');
    eq(toggle().getAttribute('aria-expanded'), 'false', 'automatic collapse');
    eq(document.activeElement, toggle(), 'focus after automatic collapse');
    toggle().click();
    app.setStops('지족', '상주');
    assert(visible(planner), 'manually opened planner closed after pick');
    toggle().click();
    app.startup({ geolocation: { getCurrentPosition: function (ok) {
      ok({ coords: { latitude: sangju.lat, longitude: sangju.lng } });
    } } });
    assert(visible(planner), 'same origin and destination require planner');
    app.setStops('지족', '상주');
    assert(planner.hidden, 'different stops should close automatic planner');
    app.setStops('이동', '이동');
    var recent = byId('recent-to').children[1];
    recent.focus();
    recent.click();
    assert(planner.hidden, 'recent pick did not close automatic planner');
    eq(document.activeElement, toggle(), 'focus after recent buttons were rebuilt');
  });

  test('ui: pending location message', function () {
    localStorage.setItem(fromKey, '지족');
    localStorage.setItem(toKey, '상주');
    app.startup(pending);
    var status = byId('result-status');
    assert(visible(status) && byId('planner').hidden, 'planner or status while locating');
    eq(status.textContent, '위치 확인 중', 'pending');
    toggle().click();
    typeStop(byId('from-stop'), '이동');
    byId('from-suggest').firstElementChild.click();
    assert(status.hidden || status.textContent !== '위치 확인 중', 'pending after pick');
    eq(byId('summary').textContent, '이동 출발 · 상주 도착', 'manual departure while locating');
    assert(visible(byId('planner')), 'manual planner closed during pending request');
  });

  test('ui: far location uses last departure', function () {
    var far = { lat: 37.5665, lng: 126.978 };
    localStorage.setItem(fromKey, '지족');
    localStorage.setItem(toKey, '남해공용터미널');
    app.startup(pending);
    app.useLocation(far);
    eq(byId('summary').textContent, '지족 출발 · 남해공용터미널 도착', 'empty origin uses saved stop');
    assert(visible(byId('planner')) && visible(byId('location-warning')), 'far fallback requires planner');
    app.useLocation(sangju);
    assert(byId('planner').hidden, 'near location should close automatic planner');
    app.useLocation(far);
    eq(byId('summary').textContent, '지족 출발 · 남해공용터미널 도착', 'remove stale located origin');
    app.setStops('이동', '남해공용터미널');
    localStorage.setItem(fromKey, '지족');
    app.useLocation(far);
    eq(byId('summary').textContent, '이동 출발 · 남해공용터미널 도착', 'keep direct origin');
    localStorage.removeItem(fromKey);
    app.useLocation(sangju);
    app.useLocation(far);
    eq(byId('from-stop').value, '', 'no fallback for stale location');
    assert(visible(byId('planner')) && visible(byId('location-warning')), 'missing fallback requires planner');
  });

  function withVisibility(check) {
    return function () {
      var originalNow = Date.now;
      var now = originalNow();
      var state = Object.getOwnPropertyDescriptor(document, 'visibilityState');
      var worker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
      function change(value) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: value });
        document.dispatchEvent(new Event('visibilitychange'));
      }
      try {
        Date.now = function () { return now; };
        Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: null } });
        check(function (ms) {
          change('hidden');
          now += ms;
          change('visible');
        });
      } finally {
        Date.now = originalNow;
        if (state) Object.defineProperty(document, 'visibilityState', state);
        else delete document.visibilityState;
        if (worker) Object.defineProperty(navigator, 'serviceWorker', worker);
        else delete navigator.serviceWorker;
      }
    };
  }

  test('ui: returning quietly updates a located departure once', withVisibility(function (away) {
    var calls = [], time = '08:00';
    app.setClock(function () { return time; });
    localStorage.setItem(toKey, '남해공용터미널');
    localStorage.setItem(fromKey, '지족');
    app.startup({ geolocation: { getCurrentPosition: function (ok, fail, options) {
      calls.push({ ok: ok, fail: fail, options: options });
    } } });
    calls[0].ok(position(sangju));
    toggle().click();
    finishMotion(byId('bus-app'));
    time = '08:02';
    away(179999);
    eq(byId('departure-time').value, time, 'clock on a short return');
    eq(calls.length, 1, 'short return');
    away(180000);
    eq(calls.length, 2, 'three minutes');
    eq(calls[1].options.maximumAge, 0, 'fresh position on return');
    eq(calls[1].options.timeout, 8000, 'return timeout');
    eq(calls[1].options.enableHighAccuracy, true, 'return accuracy');
    var button = byId('locate-me');
    assert(!button.querySelector('.busy'), 'moving pin on return');
    assert(!button.hasAttribute('aria-disabled'), 'quiet request must leave locate available');
    away(180000);
    eq(calls.length, 2, 'duplicate quiet request');
    calls[1].ok(position(timetableIndex.stopsById['이동']));
    eq(byId('summary').textContent, '이동(약 10m) 출발 · 남해공용터미널 도착', 'updated departure');
    eq(localStorage.getItem(fromKey), '지족', 'manual departure preserved');
    assert(!button.querySelector('.play') && !byId('from-stop').classList.contains('marked'), 'location motion');
    eq(byId('journey-list').getAnimations({ subtree: true }).length, 0, 'return card motion');
    typeStop(byId('departure-time'), '07:00');
    time = '09:00';
    away(1800000);
    eq(calls.length, 3, 'no controller uses location instead of reload');
    calls[2].fail({ code: 3 });
    eq(byId('departure-time').value, '07:00', 'manual time kept');
    eq(byId('summary').textContent, '이동 출발 · 남해공용터미널 도착', 'old distance removed');
    assert(byId('location-warning').hidden, 'quiet failure');
    away(180000);
    eq(calls.length, 3, 'no distance left');
    app.useLocation(sangju);
    away(180000);
    app.setStops('지족', '상주');
    calls[3].ok(position(sangju));
    away(180000);
    eq(calls.length, 4, 'no request for a chosen departure');
    eq(byId('from-stop').value, '지족', 'choice beats late reply');
  }));

  test('ui: locate press supersedes a quiet return request', withVisibility(function (away) {
    var calls = [];
    localStorage.setItem(toKey, '남해공용터미널');
    app.startup({ geolocation: { getCurrentPosition: function (ok, fail, options) {
      calls.push({ ok: ok, fail: fail, options: options });
    } } });
    calls[0].ok(position(sangju));
    toggle().click();
    var button = byId('locate-me');
    away(180000);
    eq(calls.length, 2, 'quiet return request');
    button.click();
    eq(calls.length, 3, 'rider starts a fresh request');
    eq(calls[2].options.maximumAge, 0, 'fresh position');
    assert(button.querySelector('.busy'), 'busy pin for rider request');
    button.click();
    eq(calls.length, 3, 'ignore a second rider press');
    calls[2].fail({ code: 3 });
    var warning = byId('location-warning');
    eq(warning.textContent, failureMessage, 'rider failure');
    assert(visible(warning) && !button.querySelector('.busy'), 'failure ends busy state');
    var summary = byId('summary').textContent;
    calls[1].ok(position(timetableIndex.stopsById['이동']));
    eq(byId('summary').textContent, summary, 'stale reply changed departure');
    eq(warning.textContent, failureMessage, 'stale reply cleared warning');
  }));

  test('ui: long return reloads only with a controller', withVisibility(function (away) {
    var reloads = 0;
    var original = app.setReload(function () { reloads++; });
    var restoration = history.scrollRestoration;
    try {
      history.replaceState(null, '', '#timetable');
      app.startup(timedOut);
      history.scrollRestoration = 'auto';
      away(1800000);
      eq(reloads, 0, 'uncontrolled page');
      navigator.serviceWorker.controller = {};
      away(1799999);
      eq(reloads, 0, 'under thirty minutes');
      away(1800000);
      eq(reloads, 1, 'controlled page');
      eq(history.scrollRestoration, 'manual', 'discard old timetable position');
      history.scrollRestoration = 'auto';
      app.startup(timedOut);
      eq(history.scrollRestoration, 'manual', 'new timetable document controls the scroll');
      document.dispatchEvent(new Event('visibilitychange'));
      eq(reloads, 1, 'already visible');
    } finally {
      history.scrollRestoration = restoration;
      app.setReload(original);
    }
  }));

  test('ui: minute refresh', async function () {
    var time = '08:00';
    app.setClock(function () { return time; });
    app.setStops('남해공용터미널', '상주');
    eq(currentCards()[0].querySelector('.wait').textContent, '30분 남음', 'before interval');
    time = '08:01';
    await new Promise(function (resolve) { setTimeout(resolve, 31000); });
    eq(currentCards()[0].querySelector('.wait').textContent, '29분 남음', 'after interval');
  });

  test('ui: location result while typing', function () {
    var jijok = stops.find(function (stop) { return stop.id === '지족'; });
    var retry;
    var input = byId('to-stop');
    var list = byId('to-suggest');
    var planner = byId('planner');
    var button = byId('locate-me');
    localStorage.removeItem(fromKey);
    localStorage.setItem(toKey, '이동');
    localStorage.setItem(recentKey, JSON.stringify(['이동']));
    app.startup({ geolocation: { getCurrentPosition: function (ok, fail) {
      if (!retry) fail({ code: 3 });
      retry = { ok: ok, fail: fail };
    } } });
    assert(visible(planner), 'expected automatic planner');
    button.click();
    input.focus();
    typeStop(input, '상주');
    function checkEditing() {
      assert(visible(planner) && visible(list), 'location closed suggestions');
      eq(document.activeElement, input, 'location moved focus');
      eq(input.value, '상주', 'destination text changed');
      eq(localStorage.getItem(fromKey), null, 'location saved an origin');
      eq(localStorage.getItem(toKey), '이동', 'location saved typed destination');
      eq(localStorage.getItem(recentKey), JSON.stringify(['이동']), 'location changed history');
    }
    retry.ok(position(jijok));
    checkEditing();
    eq(byId('from-stop').value, '지족', 'near origin while editing destination');
    button.click();
    retry.fail({ code: 2 });
    checkEditing();
    button.click();
    retry.ok({ coords: { latitude: 37.5665, longitude: 126.978 } });
    checkEditing();
    button.click();
    retry.ok(position(jijok));
    checkEditing();
    list.firstElementChild.click();
    assert(planner.hidden, 'next pick did not close automatic planner');
    eq(localStorage.getItem(toKey), '상주', 'explicit destination');

    app.setStops('상주', '상주');
    button.focus();
    button.click();
    typeStop(input, '상주');
    retry.ok(position(jijok));
    assert(visible(list) && document.activeElement === button, 'open list alone must prevent collapse');
    input.focus();
    press(input, 'Escape');
    button.click();
    retry.ok(position(jijok));
    assert(visible(planner) && document.activeElement === input, 'field focus alone must prevent collapse');

    button.click();
    var from = byId('from-stop');
    from.focus();
    typeStop(from, '남해공');
    retry.ok(position(jijok));
    eq(from.value, '남해공', 'late location replaced origin edit');
    assert(visible(byId('from-suggest')), 'late location closed origin suggestions');
  });

  test('ui: pick on touch leaves the field', function () {
    withPointer(true, function () {
      localStorage.removeItem(recentKey);
      app.startup(timedOut);
      app.setStops('남해공용터미널', '지족');
      toggle().click();
      var from = byId('from-stop');
      var to = byId('to-stop');
      function checkFocus() {
        assert(visible(byId('planner')), 'manually opened planner closed');
        assert(document.activeElement !== from && document.activeElement !== to, 'touch pick kept field focus');
      }
      to.focus();
      typeStop(to, '상주');
      var beach = Array.from(byId('to-suggest').children).find(function (option) {
        return option.firstElementChild.textContent === '상주해수욕장';
      });
      beach.click();
      checkFocus();
      eq(localStorage.getItem(recentKey), JSON.stringify(['상주해수욕장', '지족']), 'touch suggestion history');
      from.focus();
      typeStop(from, '이동');
      // A synthetic value assignment alone does not trigger a native change on blur.
      from.addEventListener('blur', function () {
        from.dispatchEvent(new Event('change', { bubbles: true }));
      }, { once: true });
      byId('recent-to').children[1].click();
      checkFocus();
      eq(localStorage.getItem(fromKey), '남해공용터미널', 'pick blur saved an unrelated edit');
      eq(localStorage.getItem(recentKey), JSON.stringify(['지족', '상주해수욕장']), 'touch recent history');
    });
  });

  test('ui: denied retry moves focus', function () {
    [false, true].forEach(function (coarse) {
      withPointer(coarse, function () {
        localStorage.removeItem(fromKey);
        var button = byId('locate-me');
        button.hidden = false;
        var deny;
        app.startup({ geolocation: { getCurrentPosition: function (ok, fail) {
          if (!deny) fail({ code: 3 });
          deny = fail;
        } } });
        button.focus();
        button.click();
        deny({ code: 1 });
        assert(button.hidden && visible(byId('planner')), 'denied retry visibility');
        eq(document.activeElement, coarse ? toggle() : byId('from-stop'), 'focus after denial');
      });
    });
  });

  test('ui: unanswered location falls back', async function () {
    var arrive;
    var delayed = { geolocation: { getCurrentPosition: function (ok) { arrive = ok; } } };
    function waitForFallback() {
      return new Promise(function (resolve) { setTimeout(resolve, 10100); });
    }
    localStorage.setItem(fromKey, '이동');
    localStorage.setItem(toKey, '남해공용터미널');
    app.startup(delayed);
    eq(byId('result-status').textContent, '위치 확인 중', 'first request pending');
    await waitForFallback();
    assert(!byId('locate-me').querySelector('.busy'), 'busy after ten seconds');
    eq(byId('summary').textContent, '이동 출발 · 남해공용터미널 도착', 'saved origin after ten seconds');
    motion(currentCards()[0]);
    assert(byId('location-warning').hidden && byId('planner').hidden, 'saved fallback should be silent');
    arrive(position(sangju));
    eq(byId('summary').textContent, '상주(약 10m) 출발 · 남해공용터미널 도착', 'late success ignored');
    motion(currentCards()[0], 'card-in', 200);
    eq(localStorage.getItem(fromKey), '이동', 'late success saved a location');

    localStorage.removeItem(fromKey);
    app.startup(delayed);
    toggle().click();
    motion(byId('locate-me').querySelector('.drop'), 'ico-search', 1000, 0, Infinity);
    toggle().click();
    await waitForFallback();
    motion(byId('locate-me').querySelector('.drop'));
    assert(!byId('locate-me').querySelector('.busy'), 'visible fallback still searching');
    assert(visible(byId('planner')) && visible(byId('location-warning')), 'missing fallback needs planner');
    eq(byId('location-warning').textContent, failureMessage, 'unanswered permission notice');
    app.setStops('지족', '남해공용터미널');
    arrive(position(sangju));
    eq(byId('summary').textContent, '지족 출발 · 남해공용터미널 도착', 'late success replaced direct pick');
  });

  var kakao;

  function fakeKakao() {
    var log = { urls: [], maps: [], overlays: [], lines: [], relayouts: 0, bounds: [], centers: [], levels: [] };

    function LatLng(lat, lng) {
      assert(Number.isFinite(lat) && Number.isFinite(lng), 'invalid map coordinates');
      this.lat = lat;
      this.lng = lng;
    }
    function LatLngBounds() {
      this.points = [];
      this.extend = function (point) { this.points.push(point); };
    }
    function Map(container, options) {
      eq(container.textContent, '', 'map box cleared before construction');
      this.container = container;
      this.options = options;
      this.relayout = function () { log.relayouts++; };
      this.setBounds = function (bounds) { log.bounds.push(bounds); };
      this.setCenter = function (point) { log.centers.push(point); };
      this.setLevel = function (level) { log.levels.push(level); };
      log.maps.push(this);
    }
    function layer(records) {
      return function (options) {
        this.options = options;
        this.map = options.map;
        this.setMap = function (map) { this.map = map; };
        records.push(this);
      };
    }
    log.sdk = { maps: {
      Map: Map, LatLng: LatLng, LatLngBounds: LatLngBounds,
      CustomOverlay: layer(log.overlays), Polyline: layer(log.lines)
    } };
    log.load = function (url) {
      log.urls.push(url);
      return Promise.resolve(log.sdk);
    };
    return log;
  }

  function onMap(layer) { return layer.map === kakao.maps[0]; }
  function atStop(point, id) {
    var stop = timetableIndex.stopsById[id];
    return point.lat === stop.lat && point.lng === stop.lng;
  }

  async function openMap() {
    app.showPage('map');
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  function withMapErrors(check) {
    return async function () {
      var original = console.error;
      var errors = [];
      console.error = function () { errors.push(Array.from(arguments)); };
      try {
        await check(errors);
      } finally {
        console.error = original;
      }
    };
  }

  function checkPlaces() {
    var box = byId('bus-map');
    assert(visible(box) && visible(box.firstElementChild), 'fallback notice');
    eq(box.firstElementChild.textContent, '지도를 열지 못했어요', 'map failure');
    var places = {
      '남해읍': '남해공용터미널', '이동': '이동', '상주': '상주', '미조': '본촌', '지족': '지족',
      '창선': '수산', '삼천포': '부두주차장', '설천': '노량', '남면': '가천다랭이',
      '서면': '서상마을앞', '고현': '도산(고현)', '은점': '은점'
    };
    var rows = Array.from(box.querySelectorAll('li'));
    eq(rows.length, Object.keys(places).length, 'fallback places');
    Object.keys(places).forEach(function (name) {
      var lines = timetableIndex.stopsById[places[name]].lines.join(', ');
      assert(rows.some(function (row) {
        return row.firstElementChild.textContent === name && row.lastElementChild.textContent === lines;
      }), 'missing place or lines for ' + name);
    });
    eq(box.querySelector('button, a'), null, 'interactive fallback item');
  }

  function mapButton(label) {
    var button = byId('map').querySelector('button[aria-label="' + label + '"]');
    assert(button && visible(button) && !byId('bus-map').contains(button), label);
    eq(button, byId('map-full'), 'map control');
    checkIconButton(button, label, label === '크게 보기' ? 'expand' : 'close');
    var frame = byId('map-frame').getBoundingClientRect();
    var rect = button.getBoundingClientRect();
    assert(rect.left > frame.left + frame.width / 2 && rect.bottom < frame.top + frame.height / 2,
      'keep the map button at top right, clear of the Kakao logo');
    return button;
  }

  function waitForBack(action) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        window.removeEventListener('popstate', popped);
        reject(new Error('no map popstate'));
      }, 2000);
      function popped() {
        clearTimeout(timer);
        resolve();
      }
      window.addEventListener('popstate', popped, { once: true });
      action();
    });
  }

  function checkFullMap() {
    var rect = byId('bus-map').getBoundingClientRect();
    assert(Math.abs(rect.left) <= 1 && Math.abs(rect.top) <= 1 &&
      Math.abs(rect.width - innerWidth) <= 1 && Math.abs(rect.height - innerHeight) <= 1,
      'map does not fill the viewport');
    eq(byId('map-frame').scrollWidth, byId('map-frame').clientWidth, 'full map horizontal scroll');
    eq(byId('bus-map').scrollWidth, byId('bus-map').clientWidth, 'full map contents overflow');
    assert(history.state && history.state.mapFull, 'missing full-screen history entry');
    mapButton('지도 닫기');
  }

  async function checkMapFocusRings(fallback) {
    if (fallback) window.NAMHAE_KAKAO_KEY = '';
    await openMap();
    var frame = byId('map-frame');
    var box = byId('bus-map');
    var button = byId('map-full');
    eq(box.classList.contains('map-fallback'), fallback, 'map mode');

    function checkRings(full) {
      eq(frame.classList.contains('is-full'), full, 'map size');
      var bounds = frame.getBoundingClientRect();
      frame.querySelectorAll('#bus-map, button, a[href], [tabindex]').forEach(function (control) {
        var label = (full ? 'full ' : 'small ') + (control.id || control.tagName);
        control.focus({ preventScroll: true, focusVisible: true });
        eq(document.activeElement, control, label + ' focus');
        var style = getComputedStyle(control);
        var width = parseFloat(style.outlineWidth);
        assert(control.matches(':focus-visible') && width > 0 && style.outlineStyle !== 'none', label + ' ring missing');
        var outer = width + parseFloat(style.outlineOffset);
        var rect = control.getBoundingClientRect();
        assert(rect.left - outer >= bounds.left && rect.top - outer >= bounds.top &&
          rect.right + outer <= bounds.right && rect.bottom + outer <= bounds.bottom, label + ' ring clipped');
      });
    }

    // The SDK double leaves an empty box. The scrolling fallback takes focus on its own.
    if (!fallback) box.tabIndex = -1;
    try {
      checkRings(false);
      button.click();
      checkRings(true);
    } finally {
      if (!fallback) box.removeAttribute('tabindex');
      if (frame.classList.contains('is-full')) await waitForBack(function () { button.click(); });
    }
  }

  test('ui: map focus rings', function () { return checkMapFocusRings(false); });
  test('ui: fallback map focus rings', function () { return checkMapFocusRings(true); });

  test('ui: map loading message lasts until construction', async function () {
    var finish;
    app.setKakaoLoader(function () {
      return new Promise(function (resolve) { finish = resolve; });
    });
    var box = byId('bus-map');
    app.showPage('map');
    eq(box.textContent, '지도 여는 중', 'loading');
    assert(visible(box.querySelector('.muted')), 'muted loading message');
    app.refresh();
    eq(box.textContent, '지도 여는 중', 'still loading');
    app.showPage('now');
    finish(kakao.sdk);
    await Promise.resolve();
    eq(box.textContent, '지도 여는 중', 'waiting for visible box');
    await openMap();
    eq(kakao.maps.length, 1, 'map constructed');
    eq(box.textContent, '', 'loaded');
    box.append('map tiles');
    app.refresh();
    app.showPage('now');
    await openMap();
    eq(box.textContent, 'map tiles', 'finished map left alone');
  });

  test('ui: map sdk only when map opened', async function () {
    app.startup(timedOut);
    app.showPage('now');
    eq(kakao.urls.length, 0, 'loader on startup');
    eq(app.kakaoSdkUrl('a +&'), 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=a%20%2B%26&autoload=false',
      'encoded SDK URL');
    await openMap();
    eq(kakao.urls.length, 1, 'first load');
    eq(kakao.urls[0], app.kakaoSdkUrl('test-key'), 'SDK request');
    eq(kakao.maps[0].container, byId('bus-map'), 'map container');
    var options = kakao.maps[0].options;
    eq(options.center.lat, 34.80, 'initial latitude');
    eq(options.center.lng, 127.95, 'initial longitude');
    eq(options.level, 9, 'initial level');
    var before = kakao.relayouts;
    app.showPage('now');
    await openMap();
    eq(kakao.urls.length, 1, 'repeat load');
    eq(kakao.maps.length, 1, 'map reuse');
    assert(kakao.relayouts > before, 'map re-entry did not relayout');
  });

  test('ui: map view only on map tab', async function () {
    app.showPage('now');
    assert(!visible(byId('bus-map')), 'map visible under now');
    await openMap();
    assert(visible(byId('bus-map')), 'map hidden on map tab');
    app.showPage('timetable');
    assert(!visible(byId('bus-map')), 'map visible under timetable');
  });

  test('ui: map keeps sdk link size', async function () {
    await openMap();
    var link = document.createElement('a');
    link.href = 'https://map.kakao.com/';
    var logo = document.createElement('img');
    link.style.cssText = logo.style.cssText = 'float:left;width:32px;height:10px';
    // Kakao places the scale bar first, then the logo.
    link.style.cssText += ';position:absolute;bottom:0;left:112px';
    link.appendChild(logo);
    byId('bus-map').appendChild(link);
    try {
      byId('map-frame').scrollIntoView({ block: 'end' });
      var height = link.getBoundingClientRect().height;
      assert(Math.abs(height - 10) <= 1, 'SDK logo link height ' + height);
      var box = logo.getBoundingClientRect();
      eq(box.top, link.getBoundingClientRect().top, 'logo pushed down');
      var frame = byId('map-frame').getBoundingClientRect();
      assert(box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom,
        'logo outside map frame');
      eq(box.bottom, frame.bottom, 'logo moved above scale bar');
      assert(link.contains(document.elementFromPoint(box.left + 1, box.bottom - 1)), 'logo clipped or covered');
    } finally {
      link.remove();
    }
  });

  test('ui: map shows route', async function () {
    app.setStops('남해공용터미널', '상주');
    await openMap();
    eq(kakao.lines.length, 1, 'first direct journey');
    var line = kakao.lines[0].options;
    var path = line.path;
    assert(atStop(path[0], '남해공용터미널') && atStop(path[path.length - 1], '상주'), 'route endpoints');
    assert(path.some(function (point) { return atStop(point, '이동'); }), 'missing intermediate stop');
    eq(line.strokeColor, getComputedStyle(byId('bus-map')).getPropertyValue('--accent').trim(), 'route color');
    eq(line.strokeWeight, 6, 'route weight');
    eq(line.strokeOpacity, 0.9, 'route opacity');
    eq(kakao.overlays.filter(onMap).length, 2, 'endpoint overlays');
    assert(kakao.bounds.length > 0, 'route not fitted');
    var points = kakao.bounds[kakao.bounds.length - 1].points;
    assert(path.every(function (point) { return points.some(function (p) {
      return p.lat === point.lat && p.lng === point.lng;
    }); }), 'bounds missing part of route');
  });

  test("ui: map keeps the rider's view", async function () {
    var time = '08:00';
    app.setClock(function () { return time; });
    app.setStops('남해공용터미널', '상주');
    await openMap();
    eq(kakao.bounds.length, 1, 'initial route fit');
    time = '08:01';
    app.refresh();
    document.dispatchEvent(new Event('visibilitychange'));
    eq(kakao.bounds.length, 1, 'minute or visibility reset the view');
    // A later 501 has the same stops. The 502 takes a different path to 상주.
    time = '10:15';
    app.refresh();
    eq(kakao.bounds.length, 1, 'same stops at a different time');
    time = '12:00';
    app.refresh();
    eq(kakao.bounds.length, 2, 'changed intermediate stops');
    app.setStops('남해공용터미널', '지족');
    eq(kakao.bounds.length, 3, 'destination change should fit once');
    eq(kakao.centers.length, 0, 'unexpected recenter');
    eq(kakao.levels.length, 0, 'unexpected zoom');
  });

  test('ui: map uses light colours in dark theme', async function () {
    var root = document.documentElement;
    var theme = root.getAttribute('data-theme');
    try {
      root.dataset.theme = 'dark';
      app.setStops('남해공용터미널', '상주');
      await openMap();
      function accent(node) { return getComputedStyle(node).getPropertyValue('--accent').trim(); }
      eq(accent(byId('bus-map')), '#1769E0', 'light map accent');
      eq(kakao.lines[0].options.strokeColor, '#1769E0', 'line on light tiles');
      eq(accent(byId('map-full')), '#7DB3FF', 'button follows dark theme');
      window.NAMHAE_KAKAO_KEY = '';
      app.setKakaoLoader(kakao.load);
      await openMap();
      eq(accent(byId('bus-map')), '#7DB3FF', 'fallback follows dark theme');
    } finally {
      if (theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
    }
  });

  test('ui: map with one stop', async function () {
    localStorage.setItem(fromKey, '남해공용터미널');
    localStorage.removeItem(toKey);
    app.startup(timedOut);
    await openMap();
    eq(kakao.bounds.length, 0, 'single stop should not use bounds');
    eq(kakao.centers.length, 1, 'single-stop center count');
    assert(atStop(kakao.centers[0], '남해공용터미널'), 'wrong center');
    eq(kakao.levels.length, 1, 'single-stop zoom count');
    eq(kakao.levels[0], 6, 'single-stop level');
    app.refresh();
    eq(kakao.centers.length + kakao.levels.length, 2, 'single-stop view reset on refresh');
  });

  test('ui: map updates transfer legs and location', async function () {
    app.setStops('남해공용터미널', '수산');
    await openMap();
    var lines = kakao.lines.filter(onMap);
    eq(lines.length, 2, 'one line per leg');
    var first = lines[0].options.path;
    var second = lines[1].options.path;
    assert(atStop(first[first.length - 1], '지족') && atStop(second[0], '지족') &&
      atStop(second[second.length - 1], '수산'), 'transfer or alighting point');
    app.setStops('미조·사항', '상주');
    eq(kakao.overlays.filter(onMap).length, 1, 'unlocated origin');
    eq(kakao.lines.filter(onMap).length, 1, 'old legs left on map');
    var point = { lat: sangju.lat + 0.0001, lng: sangju.lng };
    app.useLocation(point);
    assert(kakao.overlays.filter(onMap).some(function (overlay) {
      var position = overlay.options.position;
      return position.lat === point.lat && position.lng === point.lng;
    }), 'missing rider dot');
    var bounds = kakao.bounds[kakao.bounds.length - 1];
    assert(bounds.points.every(function (p) { return p.lat !== point.lat || p.lng !== point.lng; }),
      'rider coordinates used to request a map area');
    assert(atStop(kakao.centers[0], '상주'), 'single-stop center must use the stop, not the rider');
    assert(!byId('directions').href.includes(String(point.lat)), 'rider latitude in directions');
    eq(kakao.lines.filter(onMap).length, 0, 'stale route for identical stops');
    eq(kakao.urls.length, 1, 'location triggered another load');
  });

  test('ui: map falls back without key', withMapErrors(async function (errors) {
    window.NAMHAE_KAKAO_KEY = '';
    await openMap();
    eq(kakao.urls.length, 0, 'loader called without a key');
    eq(errors.length, 0, 'empty key logged an error');
    checkPlaces();
  }));

  test('ui: map falls back on loader failure', withMapErrors(async function (errors) {
    var offline = new Error('offline');
    app.setKakaoLoader(function () { return Promise.reject(offline); });
    await openMap();
    checkPlaces();
    assert(errors.length === 1 && errors[0].includes(offline), 'loader rejection lost');
    var blocked = new Error('blocked');
    app.setKakaoLoader(function () { throw blocked; });
    await openMap();
    checkPlaces();
    assert(errors.length === 2 && errors[1].includes(blocked), 'synchronous loader error lost');
    // Loading can finish on another tab before the SDK first sees its container.
    var broken = fakeKakao();
    var unavailable = new Error('unavailable');
    broken.sdk.maps.Map = function () { throw unavailable; };
    app.setKakaoLoader(broken.load);
    eq(byId('bus-map').textContent, '', 'reset left the old fallback');
    app.showPage('map');
    app.showPage('now');
    await Promise.resolve();
    await openMap();
    checkPlaces();
    assert(errors.length === 3 && errors[2].includes(unavailable), 'map drawing error lost');
  }));

  test('ui: map retries after a failure', withMapErrors(async function (errors) {
    var calls = 0;
    app.setKakaoLoader(function (url) {
      calls++;
      if (calls === 1) return Promise.reject(new Error('first load failed'));
      return kakao.load(url);
    });
    await openMap();
    checkPlaces();
    eq(errors.length, 1, 'first rejection');
    var list = byId('bus-map').querySelector('ul');
    app.refresh();
    await openMap();
    eq(calls, 1, 'retried while the list was visible');
    eq(byId('bus-map').querySelector('ul'), list, 'replaced the visible list');
    app.showPage('now');
    await openMap();
    eq(calls, 2, 'no retry on re-entry');
    eq(kakao.maps.length, 1, 'retry did not draw the map');
    eq(byId('bus-map').querySelector('ul'), null, 'list left on the map');
    assert(!byId('bus-map').classList.contains('map-fallback'), 'fallback layout left on the map');

    app.showPage('now');
    app.setKakaoLoader(kakao.load);
    navigator.onLine = false;
    app.showPage('map');
    checkPlaces();
    eq(kakao.urls.length, 1, 'offline SDK request');
    navigator.onLine = true;
    app.refresh();
    await openMap();
    checkPlaces();
    eq(kakao.urls.length, 1, 'online again while still reading places');
    app.showPage('timetable');
    await openMap();
    eq(kakao.urls.length, 2, 'next online entry did not load');
    eq(kakao.maps.length, 2, 'next online entry did not draw');
    eq(errors.length, 1, 'unexpected error during retry');
  }));

  test('ui: map loader reset discards pending work', async function () {
    var finish;
    app.setKakaoLoader(function () {
      return new Promise(function (resolve) { finish = resolve; });
    });
    app.showPage('map');
    app.setKakaoLoader(kakao.load);
    finish(kakao.sdk);
    await openMap();
    eq(kakao.urls.length, 1, 'new loader skipped');
    eq(kakao.maps.length, 1, 'retired loader drew a map');
  });

  test('ui: map ignores a late SDK', withMapErrors(async function (errors) {
    var finish;
    var loads = 0;
    app.setKakaoLoader(function () {
      loads++;
      return new Promise(function (resolve) { finish = resolve; });
    });
    app.showPage('map');
    app.showPage('now');
    await openMap();
    eq(loads, 1, 'duplicate pending load');
    eq(byId('bus-map').querySelector('li'), null, 'immediate fallback while loading');
    await new Promise(function (resolve) { setTimeout(resolve, 8100); });
    checkPlaces();
    assert(errors.length === 1 && /time.?out|timed out/i.test(errors[0].join(' ')), 'missing SDK timeout error');
    finish(kakao.sdk);
    await openMap();
    eq(loads, 1, 'retried without leaving the list');
    eq(kakao.maps.length, 0, 'late map after timeout');
    checkPlaces();
    app.showPage('now');
    await openMap();
    eq(loads, 2, 'no fresh load after leaving the timed-out map');
    finish(kakao.sdk);
    await openMap();
    eq(kakao.maps.length, 1, 'fresh map after timeout');
  }));

  test('ui: map full screen opens and closes', async function () {
    app.setStops('남해공용터미널', '상주');
    await clickTab('map');
    var box = byId('bus-map');
    var original = box.getBoundingClientRect();
    var layouts = kakao.relayouts;
    var fits = kakao.bounds.length;
    var button = mapButton('크게 보기');
    button.click();
    checkFullMap();
    [byId('summary'), document.querySelector('[role="tablist"]')].forEach(function (node) {
      var rect = node.getBoundingClientRect();
      var top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      assert(byId('map-frame').contains(top), 'full screen did not cover ' + (node.id || 'tabs'));
    });
    assert(kakao.relayouts > layouts && kakao.bounds.length > fits, 'no relayout and fit on open');
    layouts = kakao.relayouts;
    fits = kakao.bounds.length;
    var back = history.back;
    var calls = 0;
    history.back = function () { calls++; back.call(history); };
    try {
      await waitForBack(function () {
        var close = mapButton('지도 닫기');
        close.click();
        close.click();
      });
      eq(calls, 1, 'double close must go back once');
    } finally {
      history.back = back;
    }
    mapButton('크게 보기');
    eq(location.hash, '#map', 'hash after close');
    eq(box.getBoundingClientRect().width, original.width, 'restored width');
    eq(box.getBoundingClientRect().height, original.height, 'restored height');
    assert(kakao.relayouts > layouts && kakao.bounds.length > fits, 'no relayout and fit on close');
  });

  test('ui: map full screen after reload', async function () {
    history.replaceState({ mapFull: true }, '', '#map');
    app.startup(timedOut);
    eq(history.state, null, 'stale full-screen entry on load');
    eq(location.hash, '#map', 'reload hash');
    var original = byId('bus-map').getBoundingClientRect().height;
    mapButton('크게 보기').click();
    checkFullMap();
    await waitForBack(function () { mapButton('지도 닫기').click(); });
    mapButton('크게 보기');
    eq(byId('bus-map').getBoundingClientRect().height, original, 'small map after one close');
    eq(location.hash, '#map', 'hash after reload and close');
  });

  test('ui: map full screen closes on back', async function () {
    window.NAMHAE_KAKAO_KEY = '';
    app.applyFontSize('largest');
    await clickTab('map');
    checkPlaces();
    mapButton('크게 보기').click();
    checkFullMap();
    await waitForBack(function () { history.back(); });
    mapButton('크게 보기');
    eq(location.hash, '#map', 'hash after back');
    assert(byId('bus-map').getBoundingClientRect().height < innerHeight, 'still full screen');
    checkPlaces();
  });

  test('ui: approx stop labelled', async function () {
    app.setStops('상가', '상주');
    await openMap();
    assert(kakao.overlays.filter(onMap).some(function (overlay) {
      return atStop(overlay.options.position, '상가') &&
        overlay.options.content.textContent.startsWith('상가 (대략 위치)');
    }), 'missing approximate stop label');
  });

  function checkCardMotion() {
    var cards = currentCards();
    assert(cards.length >= 5, 'need a fifth card outside the stagger');
    cards.forEach(function (card, i) {
      var animation = motion(card, i < 4 ? 'card-in' : null, 200, 40 * i);
      if (animation) {
        assert(animation.effect.getComputedTiming().endTime <= 320, 'late card ' + i);
        eq(new DOMMatrix(animation.effect.getKeyframes()[0].transform).m42, 8, 'card offset');
      }
    });
  }

  test('ui: cards enter on a new trip', function () {
    app.setStops('남해공용터미널', '지족');
    app.setStops('남해공용터미널', '상주');
    checkCardMotion();
    app.setStops('남해공용터미널', '상주');
    eq(byId('journey-list').getAnimations({ subtree: true }).length, 0, 'same route');
    var time = byId('departure-time');
    time.value = '08:05';
    time.dispatchEvent(new Event('input'));
    checkCardMotion();
    var first = currentCards()[0];
    var entrance = motion(first, 'card-in', 200);
    time.dispatchEvent(new Event('change'));
    eq(motion(currentCards()[0], 'card-in', 200), entrance, 'same edit committed twice');
    byId('time-now').click();
    checkCardMotion();
    app.showPage('map');
    app.showPage('now');
    eq(byId('journey-list').getAnimations({ subtree: true }).length, 0, 'returning to old cards');
  });

  test('ui: tomorrow card enters on each new trip', function () {
    app.setClock(function () { return '23:30'; });
    var card = byId('tomorrow-first');
    function entrance() {
      assert(visible(card) && card.querySelector('.journey-times'), 'missing tomorrow bus');
      return motion(card, 'card-in', 200);
    }
    app.setStops('남해공용터미널', '상주');
    var first = entrance();
    if (first) first.finish();
    toggle().click();
    byId('swap-stops').click();
    var reverse = entrance();
    if (!reduced) assert(reverse !== first, 'swap reused the completed entrance');
    app.setStops('남해공용터미널', '지족');
    var next = entrance();
    if (!reduced) assert(next !== reverse, 'new trip reused the running entrance');
    app.refresh();
    motion(card);
  });

  test('ui: minute refresh does not animate', function () {
    var minute = '08:00';
    app.setClock(function () { return minute; });
    app.setStops('남해공용터미널', '상주');
    minute = '08:01';
    app.refresh();
    eq(currentCards()[0].querySelector('.wait').textContent, '29분 남음', 'minute changed');
    eq(byId('journey-list').getAnimations({ subtree: true }).length, 0, 'minute refresh');
    app.refresh();
    eq(byId('journey-list').getAnimations({ subtree: true }).length, 0, 'plain refresh');
  });

  test('ui: startup does not animate', function () {
    localStorage.setItem(fromKey, '남해공용터미널');
    localStorage.setItem(toKey, '상주');
    localStorage.setItem(fontKey, 'large');
    ['map', 'timetable', 'now'].forEach(function (page) {
      history.replaceState(null, '', '#' + page);
      app.startup(timedOut);
      checkPage(page);
      eq(byId('bus-app').getAnimations({ subtree: true }).length, 0, 'startup #' + page);
      assert(!byId('bus-app').querySelector('.slide, .enter, .play'), 'startup left motion armed');
    });
    currentCards();
    byId('open-settings').click();
    motion(byId('font-sizes').querySelector('.segment-mark'));
    byId('close-settings').click();
  });

  test('ui: every button has a press motion', function () {
    localStorage.removeItem(homeHintKey);
    app.startup({ userAgent: 'iPhone', standalone: false, geolocation: timedOut.geolocation });
    // A synthetic click can't hold :active. Match the actual rule against each
    // control with only that pseudo-class removed, including dynamic options.
    var rules = Array.from(document.querySelector('style').sheet.cssRules).filter(function (rule) {
      return rule.selectorText?.includes(':active') && rule.style.scale === '0.97';
    });
    eq(rules.length, 1, 'shared press rule');
    var active = rules[0].selectorText.replaceAll(':active', '');
    eq(rules[0].style.transitionDuration, '0.08s', 'press duration');
    assert(rules[0].style.backgroundColor.includes('--accent-soft'), 'pressed surface');
    assert(rules[0].style.borderColor.includes('--accent'), 'pressed border');
    var seen = new Set();
    checkLayouts(function (page) {
      var root = page === 'settings' ? byId('settings') : byId('bus-app');
      root.querySelectorAll('button, a, [role="option"]').forEach(function (node) {
        if (!visible(node) || node.closest('#bus-map')) return;
        seen.add(node);
        var style = getComputedStyle(node);
        var scale = style.transitionProperty.split(', ').indexOf('scale');
        eq(node.matches(active), true, 'missing :active on ' + (node.id || node.textContent));
        if (reduced) eq(style.transitionDuration, '0s', 'reduced press');
        else {
          assert(scale >= 0, 'missing scale on ' + (node.id || node.textContent));
          eq(style.transitionDuration.split(', ')[scale], '0.2s', 'release duration');
        }
      });
    });
    ['#home-hint button', '#map-full', '#source-list a', '#recent-to button', '[role="option"]'].forEach(function (selector) {
      assert(Array.from(seen).some(function (node) { return node.matches(selector); }), 'untested ' + selector);
    });
    var button = document.createElement('button');
    button.disabled = true;
    assert(!button.matches(active), 'disabled press');
    button.disabled = false;
    button.setAttribute('aria-disabled', 'true');
    assert(!button.matches(active), 'aria-disabled press');
    button.removeAttribute('aria-disabled');
    byId('bus-map').appendChild(button);
    try { assert(!button.matches(active), 'SDK press'); } finally { button.remove(); }
  });

  test('ui: segment mark slides', async function () {
    var mark = tab('now').parentElement.querySelector('.segment-mark');
    motion(mark);
    var changed = clickTab('timetable');
    var slide = motion(mark, 'segment-slide', 280);
    var fade = motion(byId('timetable'), 'page-in', 180);
    // Freeze both effects mid-flight before the second showPage from hashchange.
    [slide, fade].forEach(function (animation) {
      if (animation) { animation.pause(); animation.currentTime = 70; }
    });
    var midway = mark.getBoundingClientRect();
    await changed;
    eq(document.activeElement, tab('timetable'), 'click focus after hashchange');
    tab('timetable').click();
    eq(motion(mark, 'segment-slide', 280), slide, 'hashchange or repeat restarted slide');
    eq(motion(byId('timetable'), 'page-in', 180), fade, 'hashchange or repeat restarted page');
    if (slide) {
      eq(slide.currentTime, 70, 'slide shifted');
      eq(fade.currentTime, 70, 'page shifted');
      eq(mark.getBoundingClientRect().left, midway.left, 'mark jumped');
    }
    var arrow = clickTab('map', 'ArrowRight');
    var next = motion(mark, 'segment-slide', 280);
    if (next) {
      assert(next !== slide, 'second selection kept old slide');
      next.pause();
      next.currentTime = 0;
      var start = mark.getBoundingClientRect();
      assert(Math.abs(start.left - midway.left) < 1 && Math.abs(start.width - midway.width) < 1,
        'interrupted slide did not continue from visible mark');
    }
    await arrow;
    eq(document.activeElement, tab('map'), 'arrow focus after hashchange');
    eq(motion(mark, 'segment-slide', 280), next, 'arrow slide after hashchange');
    finishMotion(mark);
    tab('map').click();
    motion(mark);
    await waitForHash('timetable', function () { history.back(); });
    checkPage('timetable');
    motion(mark, 'segment-slide', 280);
    motion(byId('timetable'), 'page-in', 180);
    await waitForHash('map', function () { history.forward(); });
    checkPage('map');
    motion(mark, 'segment-slide', 280);
    motion(byId('map'), 'page-in', 180);
    byId('open-settings').click();
    var sizesMark = byId('font-sizes').querySelector('.segment-mark');
    var old = byId('font-sizes').querySelector('[aria-pressed="true"]');
    byId('font-sizes').querySelector('[data-size="largest"]').click();
    var sizeSlide = motion(sizesMark, 'segment-slide', 280);
    if (sizeSlide) {
      sizeSlide.currentTime = 0;
      var rect = sizesMark.getBoundingClientRect();
      var expected = old.getBoundingClientRect();
      assert(Math.abs(rect.left - expected.left) < 1 && Math.abs(rect.width - expected.width) < 1,
        'font slide measured before resize');
    }
    press(byId('font-sizes').querySelector('[data-size="largest"]'), 'ArrowLeft');
    eq(document.documentElement.dataset.fontSize, 'large', 'size via arrow');
    motion(sizesMark, 'segment-slide', 280);
    byId('close-settings').click();
    app.applyFontSize('small');
    byId('open-settings').click();
    motion(sizesMark);
  });

  function checkCloseIcon(id) {
    motion(byId(id).querySelector('.draw'), 'ico-draw', 350);
    motion(byId(id).querySelector('.draw-late'), 'ico-draw', 200, 250);
  }

  test('ui: icons move once per press', async function () {
    app.setStops('남해공용터미널', '상주');
    toggle().click();
    var swap = byId('swap-stops');
    swap.click();
    var up = motion(swap.querySelector('.go-up'), 'ico-go-up', 450);
    motion(swap.querySelector('.go-down'), 'ico-go-down', 450);
    swap.click();
    var again = motion(swap.querySelector('.go-up'), 'ico-go-up', 450);
    if (!reduced) assert(again !== up, 'swap icon did not restart');
    byId('open-settings').click();
    checkCloseIcon('close-settings');
    byId('close-settings').click();
    var gear = byId('open-settings').querySelector('.turn');
    var turn = motion(gear, 'ico-turn', 500);
    byId('open-settings').click();
    byId('settings').dispatchEvent(new Event('cancel', { cancelable: true }));
    assert(!byId('settings').open, 'settings cancel');
    var second = motion(gear, 'ico-turn', 500);
    if (!reduced) assert(second !== turn, 'cancel did not restart gear');
    await openMap();
    var full = byId('map-full');
    full.click();
    checkCloseIcon('map-full');
    await waitForBack(function () { full.click(); });
    motion(full.querySelector('.corner'), 'ico-spread', 350);
    full.click();
    await waitForBack(function () { press(full, 'Escape'); });
    motion(full.querySelector('.corner'), 'ico-spread', 350);
    app.showPage('now');
    app.showPage('map');
    motion(full.querySelector('.corner'));
    finishMotion(byId('bus-app'));
    app.refresh();
    document.querySelectorAll('.ico').forEach(function (svg) {
      eq(svg.getAnimations({ subtree: true }).length, 0, 'refresh moved an icon');
    });
  });

  test('ui: place icon while locating', function () {
    var ok, fail;
    var locate = byId('locate-me');
    var svg = locate.querySelector('svg');
    app.startup({ geolocation: { getCurrentPosition: function (success, failure) {
      ok = success; fail = failure;
    } } });
    fail({ code: 3 });
    if (byId('planner').hidden) toggle().click();
    function request() {
      locate.click();
      assert(svg.classList.contains('busy'), 'missing busy pin');
      motion(svg.querySelector('.drop'), 'ico-search', 1000, 0, Infinity);
      motion(svg.querySelector('.land'), 'ico-shadow', 1000, 0, Infinity);
    }
    function stopped() {
      assert(!svg.classList.contains('busy'), 'busy pin after response');
      assert(svg.getAnimations({ subtree: true }).every(function (animation) {
        return animation.effect.getTiming().iterations === 1;
      }), 'pin still repeating');
    }
    request();
    ok(position(sangju));
    stopped();
    motion(svg.querySelector('.drop'), 'ico-drop', 450);
    motion(svg.querySelector('.land'), 'ico-land', 300, 300);
    [2, 3, 1].forEach(function (code) {
      request();
      fail({ code: code });
      stopped();
    });
    assert(locate.hidden, 'denied pin visible');
  });

  test('ui: information icons play on first sight only', function () {
    var original = window.IntersectionObserver;
    var watched = new Set();
    var notify, observers = 0, observations = 0;
    // Deliver intersections explicitly, without waiting for a frame or depending
    // on which rows fit in the viewport at a particular font size.
    window.IntersectionObserver = function (callback) {
      observers++;
      var observer = this;
      notify = function (entries) { callback(entries, observer); };
      this.observe = function (node) { watched.add(node); observations++; };
      this.unobserve = function (node) { watched.delete(node); };
      this.disconnect = function () { watched.clear(); };
      this.takeRecords = function () { return []; };
    };
    function reveal(id, selector, name, duration) {
      var svg = byId(id).querySelector('.ico-info');
      assert(watched.has(svg), 'not watching ' + id);
      notify([{ target: svg, isIntersecting: false }]);
      motion(svg.querySelector(selector));
      notify([{ target: svg, isIntersecting: true }]);
      motion(svg.querySelector(selector), name, duration);
      assert(!watched.has(svg), 'still watching ' + id);
    }
    try {
      app.startup(timedOut);
      noonTimetable();
      eq(watched.size, 3, 'three pending icons');
      reveal('timetable-list', '.drive', 'ico-drive', 700);
      var before = observations;
      app.refresh();
      eq(observations, before, 'refresh re-armed observer');
      eq(watched.size, 2, 'lost unseen icons');
      motion(byId('timetable-list').querySelector('.drive'));
      reveal('last-outbound', '.rise', 'ico-rise', 600);
      motion(byId('last-outbound').querySelector('.twinkle'), 'ico-twinkle', 400, 450);
      reveal('last-return', '.draw', 'ico-draw', 350);
      eq(watched.size, 0, 'all seen');
      app.showPage('timetable');
      eq(watched.size, 0, 'same page re-armed');
      app.showPage('now');
      app.showPage('timetable');
      eq(watched.size, 3, 'reopened timetable');
      motion(byId('last-return').querySelector('.draw'));
      reveal('last-return', '.draw', 'ico-draw', 350);
      app.setStops('남해공용터미널', '상주');
      eq(watched.size, 3, 'changed trip');
      eq(observers, 1, 'observer count');
      window.IntersectionObserver = undefined;
      app.startup(timedOut);
      noonTimetable();
      eq(byId('timetable').querySelectorAll('.ico-info.play').length, 0, 'no observer fallback');
    } finally {
      window.IntersectionObserver = original;
    }
  });

  test('ui: swap moves both fields', function () {
    app.setStops('남해공용터미널', '상주');
    toggle().click();
    var from = byId('from-stop'), to = byId('to-stop');
    function swap() {
      byId('swap-stops').click();
      var origin = motion(from, 'swap-from', 200);
      var destination = motion(to, 'swap-to', 200);
      if (!reduced) {
        var y1 = new DOMMatrix(origin.effect.getKeyframes()[0].transform).m42;
        var y2 = new DOMMatrix(destination.effect.getKeyframes()[0].transform).m42;
        assert(y1 > 0 && y2 < 0, 'old origin must travel down, old destination up');
      }
      return origin;
    }
    var first = swap();
    eq(from.value, '상주', 'new origin');
    eq(to.value, '남해공용터미널', 'new destination');
    var second = swap();
    if (!reduced) assert(first !== second, 'swap must restart');
    checkCardMotion();
    toggle().click();
    toggle().click();
    motion(from);
    motion(to);
  });

  test('ui: changed field is marked', function () {
    var from = byId('from-stop'), to = byId('to-stop'), time = byId('departure-time');
    var arrive;
    localStorage.setItem(toKey, '남해공용터미널');
    app.startup({ geolocation: { getCurrentPosition: function (ok) { arrive = ok; } } });
    toggle().click();
    arrive(position(sangju));
    motion(from);
    motion(currentCards()[0]);
    app.setStops('이동', '지족');
    app.setStops('이동', '남해공용터미널');
    function marked(field) {
      [from, to, time].forEach(function (input) {
        motion(input, field === input ? 'field-mark' : null, 400);
      });
      finishMotion(byId('planner'));
    }
    byId('recent-to').children[1].click();
    eq(to.value, '지족', 'picked recent destination');
    var first = motion(to, 'field-mark', 400);
    byId('recent-to').children[1].click();
    var second = motion(to, 'field-mark', 400);
    if (!reduced) assert(first !== second, 'second destination must restart the mark');
    marked(to);
    byId('recent-to').firstElementChild.click();
    marked(null);
    byId('locate-me').click();
    arrive(position(sangju));
    eq(from.value, '상주', 'location picked');
    marked(from);
    time.value = '10:00';
    time.dispatchEvent(new Event('input'));
    byId('time-now').click();
    eq(time.value, '08:00', 'time restored');
    marked(time);
    byId('time-now').click();
    marked(null);
    localStorage.removeItem(toKey);
    app.startup(timedOut);
    byId('recent-to').firstElementChild.click();
    assert(byId('planner').hidden, 'valid pick should collapse automatic planner');
    toggle().click();
    marked(null);
  });

  test('ui: screens and planner animate on open only', function () {
    function fade(node) {
      motion(node, 'page-in', 180);
      if (node !== byId('settings')) eq(getComputedStyle(node).transform, 'none', 'opacity only');
    }
    app.showPage('timetable');
    fade(byId('timetable'));
    app.showPage('now');
    assert(byId('timetable').hidden, 'old page still visible');
    fade(byId('now'));
    var planner = byId('planner');
    toggle().click();
    var opening = motion(planner, 'planner-in', 200);
    if (opening) eq(new DOMMatrix(opening.effect.getKeyframes()[0].transform).m42, -8, 'planner offset');
    toggle().click();
    assert(planner.hidden, 'planner still visible');
    motion(planner);
    byId('open-settings').click();
    var settings = byId('settings');
    fade(settings);
    eq(getComputedStyle(settings, '::backdrop').animationName, reduced ? 'none' : 'page-in', 'backdrop');
    byId('close-settings').click();
    assert(!settings.open, 'settings still open');
    app.showPage('map');
    fade(byId('map'));
    byId('map-full').click();
    fade(byId('map-frame'));
    return waitForBack(function () { history.back(); }).then(function () {
      motion(byId('map-frame'));
      motion(byId('map-full').querySelector('.corner'), 'ico-spread', 350);
    });
  });

  async function run() {
    var failures = [];
    if (window.innerWidth !== 360) failures.push('FAIL ui: viewport width: expected 360, got ' + window.innerWidth);
    for (var entry of tests) {
      try {
        var keys = [fontKey, fromKey, toKey, recentKey, homeHintKey];
        var saved = keys.map(function (key) { return localStorage.getItem(key); });
        var originalUrl = location.href;
        var originalRestoration = history.scrollRestoration;
        var originalKey = window.NAMHAE_KAKAO_KEY;
        kakao = fakeKakao();
        var previousLoader = app.setKakaoLoader(kakao.load);
        window.NAMHAE_KAKAO_KEY = 'test-key';
        var originalOnline = Object.getOwnPropertyDescriptor(navigator, 'onLine');
        Object.defineProperty(navigator, 'onLine', { configurable: true, writable: true, value: true });
        try {
          var previousClock = app.setClock(function () { return '08:00'; });
          await entry.fn();
        } finally {
          if (originalOnline) Object.defineProperty(navigator, 'onLine', originalOnline);
          else delete navigator.onLine;
          if (byId('settings').open) byId('settings').close();
          if (location.href !== originalUrl || history.state) history.replaceState(null, '', originalUrl);
          history.scrollRestoration = originalRestoration;
          keys.forEach(function (key, i) {
            if (saved[i] === null) localStorage.removeItem(key);
            else localStorage.setItem(key, saved[i]);
          });
          // Model a fresh page between tests. Within a test, denial must survive startup.
          byId('locate-me').hidden = false;
          app.startup(timedOut);
          if (!byId('planner').hidden) toggle().click();
          if (previousClock) app.setClock(previousClock);
          document.querySelectorAll('#bus-app .ico.play').forEach(function (svg) { svg.classList.remove('play'); });
          document.getAnimations().forEach(function (animation) { animation.cancel(); });
          app.setKakaoLoader(previousLoader);
          window.NAMHAE_KAKAO_KEY = originalKey;
        }
      } catch (error) {
        var message = error?.message ?? String(error);
        failures.push('FAIL ' + entry.name + ': ' + message);
      }
    }
    result.textContent = failures.length
      ? failures.join(' || ').replace(/[\r\n\u2028\u2029]+/g, ' ')
      : 'PASS ' + tests.length;
    if (window.parent !== window) window.parent.postMessage(result.textContent, '*');
  }

  run();
})();
