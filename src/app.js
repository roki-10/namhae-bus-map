(function () {
  'use strict';

  var engine = window.NamhaeBus.engine;
  var data = window.NAMHAE_DATA;
  var index = engine.buildIndex(data.timetables, data.stops);
  var fromInput = document.getElementById('from-stop');
  var toInput = document.getElementById('to-stop');
  var suggestions = null;
  var applyingPick = false;
  var timeInput = document.getElementById('departure-time');
  var planner = document.getElementById('planner');
  var togglePlanner = document.getElementById('toggle-planner');
  var plannerOpenedByRider = false;
  var directions = document.getElementById('directions');
  var settings = document.getElementById('settings');
  var sizeButtons = document.querySelectorAll('#font-sizes button');
  var fontKey = 'namhae-bus.fontSize';
  var fromKey = 'namhae-bus.lastFrom';
  var toKey = 'namhae-bus.lastTo';
  var recentKey = 'namhae-bus.recentTo';
  var homeHintKey = 'namhae-bus.homeHintDismissed';
  var homeHint = document.getElementById('home-hint');
  var unsaved = new Map();
  var recentIds = [];
  var recentTo = document.getElementById('recent-to');
  var tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  var clock = nowInSeoul;
  var hiddenAt = null;
  var reload = function () { location.reload(); };
  var timeEdited = false;
  var refreshTimer = null;
  var journeyList = document.getElementById('journey-list');
  var nowPanel = document.getElementById('now');
  var timetable = document.getElementById('timetable');
  var timetableStatus = document.getElementById('timetable-status');
  var timetableList = document.getElementById('timetable-list');
  var lastTrip = null;
  var infoObserver = null;
  var infoIcons = {};
  var timetableScrollPending = false;
  var riderInteracted = false;
  var status = document.getElementById('result-status');
  const NO_ROUTE = '환승 1번으로는 갈 수 없어요';
  var summary = document.getElementById('results-summary');
  var count = document.getElementById('result-count');
  var tomorrow = document.getElementById('tomorrow-first');
  var locateButton = document.getElementById('locate-me');
  var geolocation;
  var locationRequest = 0;
  const OPEN_LOCATION_WAIT_MS = 10000;
  var locationFallbackTimer = null;
  var locatingOnOpen = false;
  var locatingOnReturn = false;
  var locationDistance = '';
  var riderPoint = null;
  var firstBus = null;
  var mapPanel = document.getElementById('map');
  var mapFrame = document.getElementById('map-frame');
  var mapBox = document.getElementById('bus-map');
  var mapButton = document.getElementById('map-full');
  const KAKAO_TIMEOUT_MS = 8000;
  var kakaoLoader = loadKakao;
  var mapSession = null;
  var mapClosePending = false;
  var places = [
    { label: '남해읍', id: '남해공용터미널' },
    { label: '이동', id: '이동' },
    { label: '상주', id: '상주' },
    { label: '미조', id: '본촌' },
    { label: '지족', id: '지족' },
    { label: '창선', id: '수산' },
    { label: '삼천포', id: '부두주차장' },
    { label: '설천', id: '노량' },
    { label: '남면', id: '가천다랭이' },
    { label: '서면', id: '서상마을앞' },
    { label: '고현', id: '도산(고현)' },
    { label: '은점', id: '은점' }
  ];
  var visitTrips = index.visitTrips;
  var locatedStops = data.stops.filter(function (stop) { return stop.located && !stop.approx; });

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    return document.getElementById('ico-' + name).content.firstElementChild.cloneNode(true);
  }

  function restartAnimation(className, ...nodes) {
    nodes.forEach(function (node) { node.classList.remove(className); });
    // Flush the removal once, even when both stop fields move together.
    nodes[0].getBoundingClientRect();
    nodes.forEach(function (node) { node.classList.add(className); });
  }

  function playIcon(svg) {
    restartAnimation('play', svg);
  }

  // A minute refresh rebuilds the rows. Keep each unseen SVG (and its
  // observation) attached to the same role, but never reinsert a playing SVG.
  function infoIcon(name) {
    if (!infoIcons[name] || infoIcons[name].classList.contains('play')) infoIcons[name] = icon(name);
    return infoIcons[name];
  }

  function stopWatchingIcons() {
    if (!infoObserver) return;
    infoObserver.disconnect();
    infoObserver.takeRecords();
  }

  function watchInfoIcons() {
    stopWatchingIcons();
    if (!window.IntersectionObserver || timetable.hidden || document.getElementById('last-buses').hidden) return;
    if (!infoObserver) {
      infoObserver = new IntersectionObserver(function (entries, observer) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting || !timetable.contains(entry.target) || entry.target.classList.contains('play')) return;
          observer.unobserve(entry.target);
          playIcon(entry.target);
        });
      });
    }
    timetable.querySelectorAll('.ico-info').forEach(function (svg) {
      svg.classList.remove('play');
      infoObserver.observe(svg);
    });
  }

  function markChanged(input, previous) {
    if (planner.hidden || input.value === previous) return;
    input.classList.remove('swap');
    restartAnimation('marked', input);
  }

  function notice(id, text) {
    var node = document.getElementById(id);
    if (node.textContent === text) return;
    node.textContent = text;
    node.hidden = !text;
  }

  function stopLabel(stop) {
    return stop.name + (stop.located ? '' : ' (위치 미확인)');
  }

  function resolveInput(input) {
    var name = input.value.trim().replace(/ \(위치 미확인\)$/, '');
    return index.stopsByName[name] || index.stopsById[name] || null;
  }

  function nowInSeoul() {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date());
    return parts.find(function (part) { return part.type === 'hour'; }).value + ':' +
      parts.find(function (part) { return part.type === 'minute'; }).value;
  }

  function slideMark(segments, column, instant) {
    var mark = segments.querySelector('.segment-mark');
    if (instant) {
      mark.classList.remove('slide');
      mark.style.gridColumn = column;
      return;
    }
    if (mark.style.gridColumnStart === String(column)) return;
    // Measure the visible mark, including a slide interrupted by another press.
    var before = mark.getBoundingClientRect();
    mark.classList.remove('slide');
    mark.style.gridColumn = column;
    var after = mark.getBoundingClientRect();
    if (!before.width || !after.width) return;
    mark.style.setProperty('--from-x', before.left - after.left + 'px');
    mark.style.setProperty('--from-scale', before.width / after.width);
    mark.classList.add('slide');
  }

  function displayFontSize(value, instant) {
    var sizes = ['small', 'normal', 'large', 'largest'];
    if (value === 'larger') value = 'largest';
    if (!sizes.includes(value)) value = 'normal';
    document.documentElement.dataset.fontSize = value;
    slideMark(document.getElementById('font-sizes'), sizes.indexOf(value) + 1, instant || !settings.open);
    sizeButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.size === value));
    });
    return value;
  }

  function readStored(key) {
    if (unsaved.has(key)) return unsaved.get(key);
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, value);
      unsaved.delete(key);
    } catch (error) {
      // Keep choices for this visit when device storage is unavailable.
      unsaved.set(key, value);
    }
  }

  function applyFontSize(value) {
    save(fontKey, displayFontSize(value));
  }

  function readRecent() {
    var ids;
    try {
      ids = JSON.parse(readStored(recentKey));
    } catch (error) {
      return [];
    }
    if (!Array.isArray(ids)) return [];
    return ids.filter(function (id, i) {
      return typeof id === 'string' && index.stopsById[id] && ids.indexOf(id) === i;
    }).slice(0, 3);
  }

  function renderRecent() {
    recentTo.replaceChildren();
    recentTo.hidden = !recentIds.length;
    recentIds.forEach(function (id) {
      var stop = index.stopsById[id];
      var button = element('button', '', stop.name);
      button.type = 'button';
      button.addEventListener('click', function () {
        var previous = toInput.value;
        selectStop(toInput, stop);
        markChanged(toInput, previous);
      });
      recentTo.appendChild(button);
    });
  }

  function rememberDestination(stop) {
    save(toKey, stop.id);
    recentIds = [stop.id].concat(recentIds.filter(function (id) { return id !== stop.id; })).slice(0, 3);
    save(recentKey, JSON.stringify(recentIds));
    renderRecent();
  }

  function focusedStopField() {
    var active = document.activeElement;
    return active === fromInput || active === toInput ? active : null;
  }

  function coarsePointer() {
    return window.matchMedia('(pointer: coarse)').matches;
  }

  function updatePlanner(action) {
    var open;
    if (action === 'toggle') {
      open = planner.hidden;
      plannerOpenedByRider = open;
    } else if (action === 'startup') {
      plannerOpenedByRider = false;
      open = false;
    } else {
      if (plannerOpenedByRider || locatingOnOpen) return;
      var from = resolveInput(fromInput);
      var to = resolveInput(toInput);
      open = !from || !to || from.id === to.id || action === 'far';
      // A matching name can still be a prefix. Let the next pick finish the edit.
      if (!open && action === 'location' && (focusedStopField() || suggestions)) return;
      // An outstanding notice prevents auto-collapse. Only a far result forces expansion.
      if (!open && !document.getElementById('location-warning').hidden) return;
    }
    var moveFocus = !open && planner.contains(document.activeElement);
    if (!open) closeSuggestions();
    planner.hidden = !open;
    togglePlanner.setAttribute('aria-expanded', String(open));
    if (moveFocus) togglePlanner.focus({ preventScroll: true });
    if (!open) {
      planner.classList.remove('enter');
      planner.querySelectorAll('input').forEach(function (input) { input.classList.remove('marked', 'swap'); });
      planner.querySelectorAll('.ico.play').forEach(function (svg) { svg.classList.remove('play'); });
    } else if (action === 'toggle') {
      planner.classList.add('enter');
    }
    updateLocationIcon();
  }

  function showPage(name, instant) {
    var pages = ['now', 'timetable', 'map'];
    if (!pages.includes(name)) name = 'now';
    var changed = document.getElementById(name).hidden;
    var openingMap = name === 'map' && (changed || !mapSession);
    if (name === 'timetable' && (changed || instant)) timetableScrollPending = true;
    // The click, popstate and hashchange can all select the same page.
    slideMark(tabs[0].parentElement, pages.indexOf(name) + 1, instant);
    tabs.forEach(function (tab) {
      var id = tab.getAttribute('aria-controls');
      var selected = id === name;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      var panel = document.getElementById(id);
      panel.hidden = !selected;
      if (changed || instant) panel.classList.toggle('enter', selected && !instant);
    });
    if (changed || instant) {
      journeyList.classList.remove('enter');
      tomorrow.classList.remove('enter');
      timetableList.classList.remove('enter');
      if (mapPanel.hidden) mapButton.querySelector('.ico').classList.remove('play');
      if (!instant && name === 'timetable') watchInfoIcons();
      else stopWatchingIcons();
    }
    if (name !== 'map') displayMapFull(false);
    if (openingMap) showMap();
    if (name === 'timetable') scrollToNextBus();
  }

  function showHashPage() {
    showPage(location.hash.slice(1));
  }

  function setClock(fn) {
    var previous = clock;
    clock = fn;
    refresh();
    return previous;
  }

  function setReload(fn) {
    var previous = reload;
    reload = fn;
    return previous;
  }

  function refresh() {
    if (!timeEdited) timeInput.value = clock();
    updateResults();
  }

  function updateRefreshTimer() {
    if (timeEdited) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    } else if (refreshTimer === null) {
      refreshTimer = setInterval(function () {
        var minute = clock();
        if (minute === timeInput.value) return;
        timeInput.value = minute;
        updateResults();
      }, 30000);
    }
  }

  function homeHintNeeded({ userAgent, standalone, dismissed }) {
    return /iPhone|iPad|iPod/.test(userAgent) && !standalone && !dismissed;
  }

  function hasSiteManifest() {
    // The Artifact fragment can also be hosted on HTTPS, but has no site manifest.
    return !!document.querySelector('head link[rel="manifest"][href="manifest.webmanifest"]');
  }

  async function registerServiceWorker() {
    if (hasSiteManifest() && 'serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost')) {
      try {
        await navigator.serviceWorker.register('sw.js');
      } catch (error) {
        // The timetable still works online when registration is unavailable.
      }
    }
  }

  function startup(options) {
    options = options || {};
    hiddenAt = null;
    riderInteracted = false;
    if (location.hash === '#timetable') history.scrollRestoration = 'manual';
    // A reload restores the history entry, but the new document starts in the small view.
    if (history.state && history.state.mapFull) history.replaceState(null, '');
    stopWatchingIcons();
    infoObserver = null;
    lastTrip = null;
    timeEdited = false;
    displayFontSize(readStored(fontKey), true);
    homeHint.hidden = !hasSiteManifest() || !homeHintNeeded({
      userAgent: options.userAgent ?? navigator.userAgent,
      standalone: options.standalone ?? (navigator.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches),
      dismissed: readStored(homeHintKey) === '1'
    });
    locatingOnOpen = true;
    fromInput.value = '';
    locationDistance = '';
    riderPoint = null;
    notice('location-warning', '');
    var destination = index.stopsById[readStored(toKey)];
    toInput.value = destination ? stopLabel(destination) : '';
    recentIds = readRecent();
    renderRecent();
    updatePlanner('startup');
    showPage(location.hash.slice(1), true);
    refresh();
    updateRefreshTimer();
    try {
      geolocation = options.geolocation !== undefined ? options.geolocation : navigator.geolocation;
    } catch (error) {
      geolocation = null;
    }
    requestLocation();
  }

  function updateLocationIcon() {
    var svg = locateButton.querySelector('.ico');
    var busy = !locatingOnReturn && !planner.hidden && !locateButton.hidden &&
      locateButton.getAttribute('aria-disabled') === 'true';
    if (busy) svg.classList.remove('play');
    svg.classList.toggle('busy', busy);
  }

  function stopWaitingForLocation() {
    clearTimeout(locationFallbackTimer);
    locationFallbackTimer = null;
    locatingOnOpen = false;
    locatingOnReturn = false;
    locateButton.removeAttribute('aria-disabled');
    updateLocationIcon();
  }

  function finishLocationRequest() {
    // A newer request or a direct choice supersedes any outstanding callback.
    locationRequest++;
    stopWaitingForLocation();
  }

  function requestLocation(source) {
    locatingOnReturn = source === 'return';
    clearTimeout(locationFallbackTimer);
    // Only an absent API or permission denial hides this control for the page lifetime.
    if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
      locateButton.hidden = true;
      locationFailed();
      return;
    }
    var request = ++locationRequest;
    var byRider = !locatingOnOpen && !locatingOnReturn;
    // Native disabled would discard focus before a denial can redirect it.
    if (!locatingOnReturn) locateButton.setAttribute('aria-disabled', 'true');
    updateLocationIcon();
    if (locatingOnOpen) {
      // The browser timeout excludes time spent waiting for permission. Show
      // the fallback without invalidating a later answer to this same request.
      locationFallbackTimer = setTimeout(function () {
        if (request !== locationRequest) return;
        stopWaitingForLocation();
        if (!fromInput.value) showLocationFailure();
      }, OPEN_LOCATION_WAIT_MS);
    }
    function landPin() {
      if (byRider && !planner.hidden && !locateButton.hidden) playIcon(locateButton.querySelector('.ico'));
    }
    function failed(error) {
      if (request !== locationRequest) return;
      locationFailed(error);
      landPin();
    }
    try {
      geolocation.getCurrentPosition(function (position) {
        if (request !== locationRequest) return;
        var accuracy = position.coords.accuracy;
        if (Number.isFinite(accuracy) && accuracy > 1000) return failed();
        var previous = fromInput.value;
        useLocation({ lat: position.coords.latitude, lng: position.coords.longitude });
        if (byRider) markChanged(fromInput, previous);
        landPin();
      }, failed, { enableHighAccuracy: true, timeout: 8000, maximumAge: locatingOnOpen ? 60000 : 0 });
    } catch (error) {
      failed(error);
    }
  }

  function restoreDeparture() {
    var origin = index.stopsById[readStored(fromKey)];
    fromInput.value = origin ? stopLabel(origin) : '';
    locationDistance = '';
  }

  function useLocation(point) {
    var match = engine.nearestStop(locatedStops, point);
    if (!match || !Number.isFinite(match.km)) {
      locationFailed();
      return;
    }
    var returning = locatingOnReturn;
    finishLocationRequest();
    riderPoint = { lat: point.lat, lng: point.lng };
    var distance = engine.formatDistance(match.km);
    var far = match.km > 1;
    if (far) {
      if (locationDistance || !resolveInput(fromInput)) restoreDeparture();
      notice('location-warning', '가까운 정류장이 멀어요(' + distance + '). 직접 골라 주세요');
    } else {
      notice('location-warning', '');
      fromInput.value = stopLabel(match.stop);
      locationDistance = distance;
    }
    updatePlanner(far ? 'far' : 'location');
    updateResults(returning ? 'return' : 'location');
  }

  function showLocationFailure() {
    var current = resolveInput(fromInput);
    if (!current) restoreDeparture();
    notice('location-warning', current || !fromInput.value ?
      '위치를 찾지 못했어요. 직접 골라 주세요' : '');
    updatePlanner('location');
    updateResults('location');
  }

  function locationFailed(error) {
    var returning = locatingOnReturn;
    finishLocationRequest();
    if (error && error.code === 1) {
      if (!planner.hidden && document.activeElement === locateButton) {
        var target = coarsePointer() ? togglePlanner : fromInput;
        target.focus({ preventScroll: true });
      }
      locateButton.hidden = true;
    }
    if (returning) {
      locationDistance = '';
      riderPoint = null;
      notice('location-warning', '');
      updateResults('return');
    } else showLocationFailure();
  }

  function journeySignature(journey) {
    if (!journey) return '';
    return journey.legs.map(function (leg) {
      return [visitTrips.get(leg.to).tripIndex, leg.from.stop, leg.from.min, leg.to.stop, leg.to.min].join(':');
    }).join('|');
  }

  function legVisits(leg) {
    var visits = visitTrips.get(leg.to).visits;
    return visits.slice(visits.indexOf(leg.from), visits.indexOf(leg.to) + 1);
  }

  function notesFor(journey) {
    return data.timetables.meta.notes.filter(function (note) {
      if (journey.legs.length > 1 && note.through) return false;
      var noteStop = index.stopsByName[note.stop] || index.stopsById[note.stop];
      var stopId = noteStop ? noteStop.id : null;
      if (note.pattern !== null) {
        return journey.legs.some(function (leg) {
          if (leg.pattern !== note.pattern) return false;
          if (note.stop === null) return true;
          return legVisits(leg).some(function (visit) {
            return visit.stop === stopId;
          });
        });
      }
      return stopId && (stopId === journey.dep.stop || stopId === journey.arr.stop);
    });
  }

  function luminance(hex) {
    var channels = hex.slice(1).match(/../g).map(function (pair) {
      var c = parseInt(pair, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  var badgeDark = luminance(getComputedStyle(document.documentElement).getPropertyValue('--badge-dark').trim());

  function badgeInk(color) {
    var bg = luminance(color);
    var lightContrast = 1.05 / (bg + 0.05);
    var darkContrast = (Math.max(bg, badgeDark) + 0.05) / (Math.min(bg, badgeDark) + 0.05);
    if (Math.max(lightContrast, darkContrast) < 4.5) return 'var(--badge-black)';
    return lightContrast > darkContrast ? 'var(--badge-light)' : 'var(--badge-dark)';
  }

  function routeLine(leg, text) {
    var line = element('p', 'journey-route');
    var badge = element('span', 'badge', leg.route);
    var color = data.timetables.patterns[leg.pattern].color;
    badge.style.setProperty('--route-color', color);
    badge.style.setProperty('--route-ink', badgeInk(color));
    line.appendChild(badge);
    line.appendChild(document.createTextNode(' ' + text));
    return line;
  }

  function renderJourney(journey, tag, wait) {
    var row = element(tag || 'div', 'journey');
    if (wait) row.appendChild(element('p', 'wait', wait));
    var times = element('p', 'journey-times time');
    var departure = engine.displayDep(journey.dep);
    times.append(
      element('span', journey.dep.estimated ? 'estimated' : '', departure.text), ' 출발 · ',
      element('span', journey.arr.estimated ? 'estimated' : '',
        (journey.arr.estimated ? '약 ' : '') + engine.fmt(journey.arr.min)), ' 도착'
    );
    row.appendChild(times);
    var first = journey.legs[0];
    var minutes = journey.arr.min - departure.min;
    var duration = minutes === 0 ? '1분 미만' : minutes + '분';
    if (journey.dep.estimated || journey.arr.estimated) duration = '약 ' + duration;
    if (journey.legs.length === 2 && !journey.through) {
      var second = journey.legs[1];
      var transfer = index.stopsById[first.to.stop].name;
      row.appendChild(routeLine(first, transfer + ' 환승 · ' + engine.fmt(first.to.min) + ' 도착'));
      row.appendChild(routeLine(second, engine.fmt(second.from.min) + ' 출발 · ' +
        (second.from.min - first.to.min) + '분 대기 · 총 ' + duration));
    } else {
      row.appendChild(routeLine(first, '직행 · ' + duration));
      if (journey.through) {
        row.appendChild(routeLine(journey.legs[1], index.stopsById[first.to.stop].name + '부터 번호만 바뀌어요. 계속 타세요'));
      }
    }
    var notes = notesFor(journey);
    if (notes.length) {
      var list = element('ul', 'journey-notes');
      notes.forEach(function (note) { list.appendChild(element('li', '', note.text)); });
      row.appendChild(list);
    }
    return row;
  }

  function addLastJourney(container, journey) {
    container.appendChild(renderJourney(journey));
    if (journey.dep.estimated) {
      container.appendChild(element('p', 'early-warning', '일찍 나가세요'));
    }
  }

  function renderLast(containerId, iconName, title, from, to) {
    var container = document.getElementById(containerId);
    var heading = element('h2', 'with-ico', title);
    heading.prepend(infoIcon(iconName));
    container.replaceChildren(heading);
    container.appendChild(element('p', 'muted', from.name + ' 출발 · ' + to.name + ' 도착'));
    var last = engine.lastJourneys(index, from.id, to.id);
    if (!last.overall) {
      container.appendChild(element('p', '', NO_ROUTE));
      return;
    }
    addLastJourney(container, last.overall);
    if (last.direct && journeySignature(last.direct) !== journeySignature(last.overall)) {
      container.appendChild(element('p', 'direct-label', '직행 막차'));
      addLastJourney(container, last.direct);
    }
  }

  function renderLastBuses(from, to) {
    renderLast('last-outbound', 'last', '막차', from, to);
    renderLast('last-return', 'return', '돌아오는 막차', to, from);
    document.getElementById('last-buses').hidden = false;
  }

  function scrollToNextBus() {
    // Opening #timetable can precede the first location result.
    if (!timetableScrollPending || timetable.hidden || locatingOnOpen) return;
    timetableScrollPending = false;
    var next = timetableList.querySelector('.journey:not(.past)');
    if (next) next.scrollIntoView({ block: 'center' });
  }

  function afterLoad() {
    if (timetable.hidden || !planner.hidden || locatingOnOpen || riderInteracted) return;
    timetableScrollPending = true;
    scrollToNextBus();
  }

  function renderTimetable(from, to, baseMin) {
    var day = engine.dayJourneys(index, from.id, to.id);
    day.forEach(function (journey) {
      var row = renderJourney(journey, 'li');
      if (engine.displayDep(journey.dep).min < baseMin) row.classList.add('past');
      timetableList.appendChild(row);
    });
    var next = timetableList.querySelector('.journey:not(.past)');
    if (next) {
      var label = element('span', 'visually-hidden', '다음 버스');
      next.querySelector('.journey-times').prepend(infoIcon('bus'), label, ' ');
    }
    renderLastBuses(from, to);
  }

  function showResultStatus(message, spoken) {
    var help = message === NO_ROUTE ? '남해공용터미널이나 지족까지 먼저 찾아보세요' : '';
    var text = help ? message + ' ' + help : message;
    [status, timetableStatus].forEach(function (node) {
      if (node.textContent === text) return;
      node.textContent = message;
      if (help) node.append(' ', element('span', 'notice', help));
      node.hidden = !message;
    });
    var announcement = spoken || text;
    if (summary.textContent !== announcement) summary.textContent = announcement;
  }

  function updateResults(source) {
    // A delayed location result must not scroll the rider away from the planner.
    if (!planner.hidden) timetableScrollPending = false;
    var from = resolveInput(fromInput);
    var to = resolveInput(toInput);
    var trip = { from: from && from.id, to: to && to.id, time: timeInput.value, edited: timeEdited };
    // A moving clock isn't an edit. Returning from an edited time to "now" is.
    // The first location answer (including a saved fallback) fills an empty screen.
    var hadBuses = (!nowPanel.hidden && (firstBus || !tomorrow.hidden)) ||
      (!timetable.hidden && timetableList.childElementCount);
    var newTrip = lastTrip && source !== 'return' && (source !== 'location' || hadBuses) &&
      (trip.from !== lastTrip.from || trip.to !== lastTrip.to ||
        (trip.time !== lastTrip.time && (trip.edited || lastTrip.edited)));
    // A time picker can fire input and change together. Keep the cards and
    // their current entrance when the second event commits the same edit.
    if (source === 'time' && lastTrip && lastTrip.edited && !newTrip) return;
    lastTrip = trip;
    firstBus = renderResults(from, to);
    notice('timetable-time', timeEdited && timetableList.childElementCount ? timeInput.value + ' 기준' : '');
    scrollToNextBus();
    journeyList.classList.toggle('enter', !!(newTrip && !nowPanel.hidden && firstBus));
    if (newTrip && !nowPanel.hidden && !tomorrow.hidden) restartAnimation('enter', tomorrow);
    else tomorrow.classList.remove('enter');
    timetableList.classList.toggle('enter', !!(newTrip && !timetable.hidden && timetableList.childElementCount));
    if (newTrip && !timetable.hidden) watchInfoIcons();
    drawMap();
  }

  function renderResults(from, to) {
    var distance = locationDistance ? '(' + locationDistance + ')' : '';
    var origin = from ? from.name + distance + ' 출발' : '출발지 선택';
    document.getElementById('summary').textContent = origin + ' · ' + (to ? to.name + ' 도착' : '도착지 선택');
    directions.hidden = !from || !from.located || from.approx;
    if (directions.hidden) directions.removeAttribute('href');
    else directions.href = engine.kakaoDirectionsUrl(from);
    journeyList.replaceChildren();
    timetableList.replaceChildren();
    document.getElementById('last-buses').hidden = true;
    tomorrow.replaceChildren();
    tomorrow.hidden = true;
    count.textContent = '';
    var missing = [], approximate = [];
    [from, to].forEach(function (stop) {
      if (!stop) return;
      if (!stop.located) missing.push(stop.name);
      else if (stop.approx) approximate.push(stop.name);
    });
    var messages = [];
    if (missing.length) messages.push(missing.join(', ') + ': 위치를 아직 몰라요');
    if (approximate.length) messages.push(approximate.join(', ') + ': 정확한 위치를 아직 몰라요');
    notice('selection-notice', messages.join(' '));
    if (!from || !to) {
      if (!from && locatingOnOpen) showResultStatus('위치 확인 중');
      else showResultStatus(!from ? '출발지를 골라 주세요' : '도착지를 골라 주세요');
      return;
    }
    if (from.id === to.id) {
      showResultStatus('출발과 도착이 같아요');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(timeInput.value)) {
      showResultStatus('출발 시각을 골라 주세요');
      return;
    }
    var baseMin = engine.toMin(timeInput.value);
    renderTimetable(from, to, baseMin);
    // Prune before applying the eight-card limit so duplicate arrivals do not consume rows.
    var candidates = engine.findJourneys(index, from.id, to.id, baseMin, { limit: Infinity });
    var firstShown;
    for (var journey of engine.pruneJourneys(index, candidates)) {
      var minutes = engine.waitMinutes(journey.dep, baseMin);
      if (!Number.isFinite(minutes) || minutes < 0) continue;
      if (!firstShown) firstShown = journey;
      var wait = engine.formatWait(minutes, journey.dep.estimated, baseMin, !timeEdited);
      journeyList.appendChild(renderJourney(journey, 'li', wait));
      if (journeyList.children.length === 8) break;
    }
    var total = journeyList.children.length;
    if (total) {
      count.textContent = total + '개';
      showResultStatus('', to.name + ' 행 버스 ' + total + '개, 첫 버스 ' + engine.displayDep(firstShown.dep).text);
      return firstShown;
    }
    var first = engine.firstJourney(index, from.id, to.id);
    if (!first) {
      showResultStatus(NO_ROUTE);
      return;
    }
    var past = '오늘 막차가 지났어요';
    showResultStatus(past, past + '. 내일 첫차 ' + engine.displayDep(first.dep).text);
    tomorrow.hidden = false;
    tomorrow.appendChild(element('h2', '', '내일 첫차'));
    tomorrow.appendChild(renderJourney(first));
  }

  function stopsChanged(input, action) {
    // No single input means both were changed by a swap or setStops.
    if (!input || input === fromInput) {
      finishLocationRequest();
      locationDistance = '';
      notice('location-warning', '');
      var from = resolveInput(fromInput);
      if (action && from) save(fromKey, from.id);
    }
    // Settle focus before rebuilding the recent buttons, one of which may be focused.
    if (action === 'pick') updatePlanner('pick');
    if (action && (!input || input === toInput)) {
      var to = resolveInput(toInput);
      if (to) rememberDestination(to);
    }
    updateResults();
  }

  function setStops(fromId, toId) {
    closeSuggestions();
    fromInput.value = stopLabel(index.stopsById[fromId]);
    toInput.value = stopLabel(index.stopsById[toId]);
    stopsChanged(null, 'pick');
  }

  function selectStop(input, stop) {
    closeSuggestions();
    input.value = stopLabel(stop);
    // Focus changes during a pick can dispatch change on either stop field.
    applyingPick = true;
    try {
      stopsChanged(input, 'pick');
      if (coarsePointer()) {
        var focused = focusedStopField();
        if (focused) focused.blur();
      } else if (!planner.hidden) {
        input.focus({ preventScroll: true });
      }
    } finally {
      applyingPick = false;
    }
  }

  function closeSuggestions() {
    if (!suggestions) return;
    suggestions.input.setAttribute('aria-expanded', 'false');
    suggestions.input.removeAttribute('aria-activedescendant');
    suggestions.list.hidden = true;
    suggestions.list.replaceChildren();
    suggestions = null;
  }

  function showSuggestions(input) {
    closeSuggestions();
    if (!/[^\s·]/.test(input.value)) return;
    var list = document.getElementById(input.getAttribute('aria-controls'));
    var matches = engine.suggestStops(data.stops, input.value);
    matches.forEach(function (match, i) {
      var option = element('div');
      option.id = list.id + '-' + i;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.append(element('strong', '', match.stop.name), ' ', element('span', 'muted', match.stop.lines.join(', ')));
      option.addEventListener('click', function () { selectStop(input, match.stop); });
      list.appendChild(option);
    });
    if (!matches.length) {
      var message = element('p', 'inset muted', '비슷한 정류장이 없어요');
      message.setAttribute('role', 'status');
      list.appendChild(message);
    }
    suggestions = { input: input, list: list, active: -1 };
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function suggestionKeydown(event) {
    if (!suggestions || suggestions.input !== event.currentTarget || event.isComposing) return;
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      closeSuggestions();
      return;
    }
    var options = suggestions.list.querySelectorAll('[role="option"]');
    var active = suggestions.active;
    if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      options[active].click();
      return;
    }
    if (!options.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    if (active >= 0) options[active].setAttribute('aria-selected', 'false');
    if (event.key === 'ArrowDown') active = (active + 1) % options.length;
    else active = active <= 0 ? options.length - 1 : active - 1;
    suggestions.active = active;
    options[active].setAttribute('aria-selected', 'true');
    suggestions.input.setAttribute('aria-activedescendant', options[active].id);
    options[active].scrollIntoView({ block: 'nearest' });
  }

  function kakaoSdkUrl(key) {
    return 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=' + encodeURIComponent(key) + '&autoload=false';
  }

  function loadKakao(url) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = url;
      script.addEventListener('error', reject);
      script.addEventListener('load', function () {
        try {
          window.kakao.maps.load(function () { resolve(window.kakao); });
        } catch (error) {
          reject(error);
        }
      });
      document.head.appendChild(script);
    });
  }

  function clearLayers(session) {
    session.layers.forEach(function (layer) { layer.setMap(null); });
    session.layers = [];
  }

  function resetMap() {
    if (mapSession) {
      clearTimeout(mapSession.timer);
      clearLayers(mapSession);
      mapSession = null;
    }
    mapBox.classList.remove('map-fallback');
    mapBox.removeAttribute('style');
    mapBox.replaceChildren();
  }

  function setKakaoLoader(fn) {
    var previous = kakaoLoader;
    kakaoLoader = fn;
    resetMap();
    return previous;
  }

  function mapUnavailable(session, error) {
    if (session !== mapSession || session.failed) return;
    clearTimeout(session.timer);
    session.failed = true;
    if (error) console.error(error);
    // The SDK may already have set overflow and positioning before failing.
    mapBox.removeAttribute('style');
    var message = element('p', 'notice', '지도를 열지 못했어요');
    message.setAttribute('role', 'status');
    var list = element('ul', 'groups');
    places.forEach(function (place) {
      var stop = index.stopsById[place.id];
      var item = element('li', 'stack');
      item.appendChild(element('strong', '', place.label));
      item.appendChild(element('span', 'muted', stop.lines.join(', ')));
      list.appendChild(item);
    });
    mapBox.classList.add('map-fallback');
    mapBox.replaceChildren(message, list);
  }

  function showMap() {
    var key = window.NAMHAE_KAKAO_KEY;
    var canLoad = key && navigator.onLine !== false;
    // showPage calls this on entry. A refresh must leave the visible place list alone.
    if (mapSession && mapSession.failed && canLoad) resetMap();
    if (mapSession) {
      drawMap(true);
      return;
    }
    var session = { layers: [] };
    mapSession = session;
    function failed(error) { mapUnavailable(session, error || new Error('Kakao Maps SDK unavailable')); }
    if (!canLoad) {
      mapUnavailable(session);
      return;
    }
    mapBox.replaceChildren(element('div', 'muted map-loading', '지도 여는 중'));
    session.timer = setTimeout(function () {
      failed(new Error('Kakao Maps SDK load timed out'));
    }, KAKAO_TIMEOUT_MS);
    try {
      kakaoLoader(kakaoSdkUrl(key)).then(function (kakao) {
        // A reset or a timeout retires this load, including a late maps.load callback.
        if (session !== mapSession || session.failed) return;
        clearTimeout(session.timer);
        session.maps = kakao.maps;
        if (!session.maps) return failed();
        drawMap(true);
      }).catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  function drawMap(relayout) {
    var session = mapSession;
    if (!session || !session.maps || session.failed || mapPanel.hidden) return;
    // The SDK can finish while the panel is hidden. Create the map only at a visible size.
    try {
      if (!session.map) {
        var maps = session.maps;
        mapBox.replaceChildren();
        session.map = new maps.Map(mapBox, { center: new maps.LatLng(34.80, 127.95), level: 9 });
      }
      if (relayout) session.map.relayout();
      drawRoute(session, relayout);
    } catch (error) {
      mapUnavailable(session, error);
    }
  }

  function drawRoute(session, relayout) {
    var maps = session.maps;
    clearLayers(session);
    var from = resolveInput(fromInput);
    var to = resolveInput(toInput);
    var legs = firstBus ? firstBus.legs.map(function (leg) {
      return legVisits(leg).map(function (visit) { return visit.stop; });
    }) : [];
    var points = new Map();
    function routePoint(stop) {
      if (!points.has(stop.id)) points.set(stop.id, new maps.LatLng(stop.lat, stop.lng));
      return points.get(stop.id);
    }
    function dot(position, kind, stop) {
      var node = element('div', 'map-point ' + kind);
      if (stop) {
        node.appendChild(element('span', 'map-label', stop.name + (stop.approx ? ' (대략 위치)' : '')));
      } else {
        node.setAttribute('aria-label', '내 위치');
        node.setAttribute('role', 'img');
      }
      session.layers.push(new maps.CustomOverlay({
        map: session.map, position: position, content: node, xAnchor: 0.5, yAnchor: 0.5
      }));
    }
    if (legs.length) {
      var accent = getComputedStyle(mapBox).getPropertyValue('--accent').trim();
      legs.forEach(function (ids) {
        var path = ids.map(function (id) { return index.stopsById[id]; })
          .filter(function (stop) { return stop.located; });
        if (path.length < 2) return;
        session.layers.push(new maps.Polyline({
          map: session.map, path: path.map(routePoint), strokeColor: accent, strokeWeight: 6, strokeOpacity: 0.9
        }));
      });
    }
    if (from && from.located) dot(routePoint(from), 'map-origin', from);
    if (to && to.located && to !== from) dot(routePoint(to), 'map-destination', to);
    // Device coordinates are used only for this local dot, never to frame or request tiles.
    if (riderPoint) dot(new maps.LatLng(riderPoint.lat, riderPoint.lng), 'map-rider');
    // Preserve the rider's pan and zoom when only the time or theme changed.
    var routeKey = JSON.stringify([from && from.id, to && to.id, legs]);
    if (!relayout && routeKey === session.routeKey) return;
    session.routeKey = routeKey;
    if (points.size === 1) {
      session.map.setCenter(points.values().next().value);
      session.map.setLevel(6);
    } else if (points.size > 1) {
      var bounds = new maps.LatLngBounds();
      points.forEach(function (point) { bounds.extend(point); });
      // Keep endpoint labels inside the map on a narrow screen.
      var inset = Math.min(mapBox.clientWidth, mapBox.clientHeight) / 4;
      session.map.setBounds(bounds, inset, inset, inset, inset);
    }
  }

  function displayMapFull(on) {
    if (mapFrame.classList.contains('is-full') === on) return;
    mapFrame.classList.toggle('is-full', on);
    mapButton.replaceChildren(icon(on ? 'close' : 'expand'));
    mapButton.setAttribute('aria-label', on ? '지도 닫기' : '크게 보기');
    document.querySelector('#bus-app > header').inert = on;
    document.querySelector('[role="tablist"]').inert = on;
    drawMap(true);
    if (!mapPanel.hidden) playIcon(mapButton.querySelector('.ico'));
  }

  function setMapFull(on) {
    if (mapPanel.hidden || mapFrame.classList.contains('is-full') === on) return;
    if (on) {
      // showPage('map') can also be called directly, without a tab click.
      if (location.hash !== '#map') history.replaceState(null, '', '#map');
      history.pushState({ mapFull: true }, '');
      displayMapFull(true);
    } else if (!mapClosePending) {
      mapClosePending = true;
      history.back();
    }
  }

  document.getElementById('open-settings').appendChild(icon('settings'));
  document.getElementById('close-settings').appendChild(icon('close'));
  locateButton.appendChild(icon('place'));
  document.getElementById('swap-stops').appendChild(icon('swap'));
  mapButton.appendChild(icon('expand'));

  // iPhone Safari needs a touchstart listener on an ancestor to apply :active.
  document.getElementById('bus-app').addEventListener('touchstart', function () {}, { passive: true });

  data.timetables.meta.sources.forEach(function (source) {
    var item = element('li');
    var link = element('a', '', source.line + ' · ' + source.revision + ' 개정');
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener';
    item.appendChild(link);
    document.getElementById('source-list').appendChild(item);
  });
  data.timetables.meta.notes.forEach(function (note) {
    document.getElementById('all-notes').appendChild(element('li', '', note.text));
  });
  document.getElementById('contact').textContent = data.timetables.meta.contact;
  homeHint.querySelector('button').addEventListener('click', function () {
    save(homeHintKey, '1');
    homeHint.hidden = true;
  });
  togglePlanner.addEventListener('click', function () {
    updatePlanner('toggle');
  });
  function closeSettings() {
    settings.close();
    settings.querySelector('.segment-mark').classList.remove('slide');
    settings.querySelector('.ico').classList.remove('play');
    playIcon(document.querySelector('#open-settings .ico'));
  }
  document.getElementById('open-settings').addEventListener('click', function () {
    settings.showModal();
    this.querySelector('.ico').classList.remove('play');
    playIcon(document.querySelector('#close-settings .ico'));
  });
  document.getElementById('close-settings').addEventListener('click', closeSettings);
  settings.addEventListener('cancel', function (event) {
    event.preventDefault();
    closeSettings();
  });
  sizeButtons.forEach(function (button) {
    button.addEventListener('click', function () { applyFontSize(button.dataset.size); });
  });
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.getAttribute('aria-controls');
      location.hash = name;
      showPage(name);
      // Chrome clears focus when the hash targets a still-hidden panel.
      tab.focus({ preventScroll: true });
    });
  });
  [tabs, sizeButtons].forEach(function (buttons) {
    buttons.forEach(function (button, i) {
      button.addEventListener('keydown', function (event) {
        var next;
        if (event.key === 'ArrowRight') next = (i + 1) % buttons.length;
        else if (event.key === 'ArrowLeft') next = (i + buttons.length - 1) % buttons.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = buttons.length - 1;
        else return;
        event.preventDefault();
        buttons[next].focus();
        buttons[next].click();
      });
    });
  });
  ['touchstart', 'pointerdown', 'click', 'wheel', 'keydown'].forEach(function (type) {
    window.addEventListener(type, function () { riderInteracted = true; }, { capture: true, passive: true });
  });
  // The browser can scroll to the fragment after the first timetable render.
  window.addEventListener('load', function () { setTimeout(afterLoad, 0); });
  window.addEventListener('hashchange', showHashPage);
  window.addEventListener('popstate', function (event) {
    if (settings.open) closeSettings();
    mapClosePending = false;
    var full = !!(event.state && event.state.mapFull && location.hash === '#map');
    if (full) showPage('map');
    displayMapFull(full);
  });
  planner.addEventListener('submit', function (event) { event.preventDefault(); });
  // A press on a choice must not commit the typed prefix before its click runs.
  [document.getElementById('from-suggest'), document.getElementById('to-suggest'), recentTo].forEach(function (list) {
    list.addEventListener('mousedown', function (event) { event.preventDefault(); });
  });
  [fromInput, toInput].forEach(function (input) {
    function updateStopInput() {
      stopsChanged(input);
      showSuggestions(input);
    }
    input.addEventListener('input', updateStopInput);
    input.addEventListener('compositionend', updateStopInput);
    input.addEventListener('change', function () {
      if (!applyingPick) stopsChanged(input, 'change');
    });
    input.addEventListener('keydown', suggestionKeydown);
  });
  document.addEventListener('pointerdown', function (event) {
    if (suggestions && event.target !== suggestions.input &&
        !suggestions.list.contains(event.target) && !recentTo.contains(event.target)) {
      closeSuggestions();
    }
  });
  ['input', 'change'].forEach(function (type) {
    timeInput.addEventListener(type, function () {
      timeEdited = true;
      updateRefreshTimer();
      updateResults('time');
    });
  });
  document.getElementById('swap-stops').addEventListener('click', function () {
    closeSuggestions();
    var previous = fromInput.value;
    fromInput.value = toInput.value;
    toInput.value = previous;
    stopsChanged(null, 'pick');
    if (planner.hidden) return;
    fromInput.classList.remove('marked');
    toInput.classList.remove('marked');
    restartAnimation('swap', fromInput, toInput);
    playIcon(this.querySelector('.ico'));
  });
  document.getElementById('time-now').addEventListener('click', function () {
    var previous = timeInput.value;
    timeEdited = false;
    updateRefreshTimer();
    refresh();
    markChanged(timeInput, previous);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (document.visibilityState !== 'visible') return;
    var away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    if (away >= 30 * 60000 && navigator.serviceWorker && navigator.serviceWorker.controller) {
      if (location.hash === '#timetable') history.scrollRestoration = 'manual';
      reload();
      return;
    }
    if (!timeEdited) refresh();
    if (away >= 3 * 60000 && locationDistance && !locatingOnReturn && !locateButton.hasAttribute('aria-disabled')) {
      requestLocation('return');
    }
  });
  mapButton.addEventListener('click', function () {
    setMapFull(!mapFrame.classList.contains('is-full'));
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !settings.open && mapFrame.classList.contains('is-full')) {
      event.preventDefault();
      setMapFull(false);
    }
  });
  locateButton.addEventListener('click', function () {
    if (locateButton.getAttribute('aria-disabled') !== 'true') requestLocation();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    drawMap();
  });
  window.NamhaeBus.app = {
    homeHintNeeded: homeHintNeeded,
    kakaoSdkUrl: kakaoSdkUrl,
    setKakaoLoader: setKakaoLoader,
    setMapFull: setMapFull,
    showPage: showPage,
    afterLoad: afterLoad,
    applyFontSize: applyFontSize,
    setClock: setClock,
    setReload: setReload,
    setStops: setStops,
    useLocation: useLocation,
    locationFailed: locationFailed,
    refresh: refresh,
    startup: startup
  };
  startup();
  registerServiceWorker();
})();
