(function () {
  'use strict';

  var app = window.NamhaeBus.app;
  var tests = [];
  var pages = ['now', 'timetable', 'map'];
  var fontKey = 'namhae-bus.fontSize';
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

  function clickTab(name) {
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
      tab(name).click();
    });
  }

  function checkLayouts(check) {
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
    app.startup();
    eq(getComputedStyle(root).fontSize, '19px', 'saved size on startup');
    localStorage.setItem(fontKey, 'larger');
    app.startup();
    eq(getComputedStyle(root).fontSize, '16px', 'invalid saved size');
  });

  test('ui: no horizontal scroll at largest', function () {
    app.applyFontSize('largest');
    app.setStops('남해공용터미널', '상주');
    eq(byId('summary').textContent, '남해공용터미널 → 상주', 'stop summary');
    checkLayouts(function (page) {
      var width = document.documentElement.scrollWidth;
      assert(width <= window.innerWidth, page + ': ' + width + ' > ' + window.innerWidth);
    });
  });

  test('ui: tap targets', function () {
    checkLayouts(function (page) {
      document.querySelectorAll('button, a, [role="tab"], [role="option"]').forEach(function (node) {
        if (!visible(node)) return;
        var height = node.getBoundingClientRect().height;
        assert(height >= 44, page + ' ' + (node.id || node.textContent) + ' height ' + height);
      });
    });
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
    eq(options[0].lastElementChild.getBoundingClientRect().left, left, 'route names left edge');
    assert(list.getBoundingClientRect().top >= input.getBoundingClientRect().bottom, 'list above field');
    assert(byId('swap-stops').getBoundingClientRect().top >= list.getBoundingClientRect().bottom,
      'list covers next control');
    byId('summary').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    eq(visible(list), false, 'outside press closes suggestions');
    eq(input.getAttribute('aria-expanded'), 'false', 'destination collapsed');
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
    eq(byId('summary').textContent, '남해공용터미널 → 상주', 'picked summary');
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
    eq(byId('summary').textContent, '남해공용터미널 → 상주', 'keyboard summary');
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

  async function run() {
    for (var entry of tests) {
      try {
        var savedFont = localStorage.getItem(fontKey);
        var originalUrl = location.href;
        var plannerHidden = byId('planner').hidden;
        try {
          await entry.fn();
        } finally {
          if (byId('settings').open) byId('settings').close();
          if (byId('planner').hidden !== plannerHidden) toggle().click();
          if (location.href !== originalUrl) history.replaceState(null, '', originalUrl);
          if (savedFont === null) localStorage.removeItem(fontKey);
          else localStorage.setItem(fontKey, savedFont);
          app.startup();
        }
      } catch (error) {
        result.textContent = 'FAIL ' + entry.name + ': ' + error.message;
        return;
      }
    }
    result.textContent = 'PASS ' + tests.length;
  }

  run();
})();
