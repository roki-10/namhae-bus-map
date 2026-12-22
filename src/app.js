(function () {
  'use strict';

  var engine = window.NamhaeBus.engine;
  var data = window.NAMHAE_DATA;
  var index = engine.buildIndex(data.timetables, data.stops);
  var inViewer = !!(window.claude && typeof window.claude.use === 'function');
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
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
  var unsaved = new Map();
  var recentIds = [];
  var recentTo = document.getElementById('recent-to');
  var tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  var clock = nowInSeoul;
  var timeEdited = false;
  var refreshTimer = null;
  var journeyList = document.getElementById('journey-list');
  var timetable = document.getElementById('timetable');
  var timetableList = document.getElementById('timetable-list');
  var timetableScrollPending = false;
  var status = document.getElementById('result-status');
  var summary = document.getElementById('results-summary');
  var count = document.getElementById('result-count');
  var tomorrow = document.getElementById('tomorrow-first');
  var locateButton = document.getElementById('locate-me');
  var geolocation;
  var locationRequest = 0;
  const OPEN_LOCATION_WAIT_MS = 10000;
  var locationFallbackTimer = null;
  var locatingOnOpen = false;
  var locationDistance = '';
  var pendingMapStop = null;
  var markers = new Map();
  var tapTargets = new Map();
  var places = [
    { label: '남해읍', id: '남해공용터미널' },
    { label: '이동', id: '이동' },
    { label: '상주', id: '상주' },
    { label: '미조', id: '본촌' },
    { label: '지족', id: '지족' },
    { label: '창선', id: '수산' },
    { label: '삼천포', id: '부두주차장' }
  ];
  var hubs = new Set(places.map(function (place) { return place.id; }));
  var routesByStop = new Map();
  var placeLabels = null;
  var visitTrips = index.visitTrips;
  var map = null;
  var bounds = null;
  var fitPending = false;
  var recoveringMap = false;
  var tileLayer = null;
  var locatedStops = data.stops.filter(function (stop) { return stop.located; });

  Object.keys(data.timetables.patterns).forEach(function (id) {
    var pattern = data.timetables.patterns[id];
    var patternStops = new Set(pattern.stops.map(function (name) {
      return index.stopsByName[name].id;
    }));
    patternStops.forEach(function (id) {
      if (!routesByStop.has(id)) routesByStop.set(id, new Set());
      var routes = routesByStop.get(id);
      routes.add(pattern.route);
      if (routes.size >= 3) hubs.add(id);
    });
  });

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function notice(id, text) {
    var node = document.getElementById(id);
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

  function displayFontSize(value) {
    if (!['small', 'normal', 'large', 'largest'].includes(value)) value = 'normal';
    document.documentElement.dataset.fontSize = value;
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
      button.addEventListener('click', function () { selectStop(toInput, stop); });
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
  }

  function showPage(name) {
    if (!['now', 'timetable', 'map'].includes(name)) name = 'now';
    var openingMap = name === 'map' && document.getElementById('map').hidden;
    if (name === 'timetable' && timetable.hidden) timetableScrollPending = true;
    tabs.forEach(function (tab) {
      var id = tab.getAttribute('aria-controls');
      var selected = id === name;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(id).hidden = !selected;
    });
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

  function startup(options) {
    displayFontSize(readStored(fontKey));
    locatingOnOpen = true;
    fromInput.value = '';
    locationDistance = '';
    pendingMapStop = null;
    notice('location-warning', '');
    var destination = index.stopsById[readStored(toKey)];
    toInput.value = destination ? stopLabel(destination) : '';
    recentIds = readRecent();
    renderRecent();
    updatePlanner('startup');
    showHashPage();
    refresh();
    updateRefreshTimer();
    try {
      geolocation = options && options.geolocation !== undefined ? options.geolocation : navigator.geolocation;
    } catch (error) {
      geolocation = null;
    }
    requestLocation();
  }

  function stopWaitingForLocation() {
    clearTimeout(locationFallbackTimer);
    locationFallbackTimer = null;
    locatingOnOpen = false;
    locateButton.removeAttribute('aria-disabled');
  }

  function finishLocationRequest() {
    // A newer request or a direct choice supersedes any outstanding callback.
    locationRequest++;
    stopWaitingForLocation();
  }

  function requestLocation() {
    clearTimeout(locationFallbackTimer);
    // Only an absent API or permission denial hides this control for the page lifetime.
    if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
      locateButton.hidden = true;
      locationFailed();
      return;
    }
    var request = ++locationRequest;
    // Native disabled would discard focus before a denial can redirect it.
    locateButton.setAttribute('aria-disabled', 'true');
    if (locatingOnOpen) {
      // The browser timeout excludes time spent waiting for permission. Show
      // the fallback without invalidating a later answer to this same request.
      locationFallbackTimer = setTimeout(function () {
        if (request !== locationRequest) return;
        stopWaitingForLocation();
        if (!fromInput.value) showLocationFailure();
      }, OPEN_LOCATION_WAIT_MS);
    }
    function failed(error) {
      if (request === locationRequest) locationFailed(error);
    }
    try {
      geolocation.getCurrentPosition(function (position) {
        if (request !== locationRequest) return;
        useLocation({ lat: position.coords.latitude, lng: position.coords.longitude });
      }, failed, { timeout: 8000, maximumAge: 300000 });
    } catch (error) {
      failed(error);
    }
  }

  function restoreDeparture() {
    var origin = index.stopsById[readStored(fromKey)];
    fromInput.value = origin ? stopLabel(origin) : '';
    locationDistance = '';
    pendingMapStop = null;
  }

  function useLocation(point) {
    var match = engine.nearestStop(locatedStops, point);
    if (!match || !Number.isFinite(match.km)) {
      locationFailed();
      return;
    }
    finishLocationRequest();
    var distance = engine.formatDistance(match.km);
    var far = match.km > 1;
    if (far) {
      if (locationDistance || !resolveInput(fromInput)) restoreDeparture();
      notice('location-warning', '가까운 정류장이 멀어요(' + distance + '). 정류장을 직접 골라 주세요');
    } else {
      notice('location-warning', '');
      fromInput.value = stopLabel(match.stop);
      locationDistance = distance;
      pendingMapStop = match.stop;
    }
    updatePlanner(far ? 'far' : 'location');
    updateResults();
    showLocatedStop();
  }

  function showLocationFailure() {
    var current = resolveInput(fromInput);
    if (!current) restoreDeparture();
    notice('location-warning', current || !fromInput.value ?
      '위치를 확인하지 못했어요. 정류장을 직접 골라 주세요' : '');
    updatePlanner('location');
    updateResults();
  }

  function locationFailed(error) {
    finishLocationRequest();
    if (error && error.code === 1) {
      if (!planner.hidden && document.activeElement === locateButton) {
        var target = coarsePointer() ? togglePlanner : fromInput;
        target.focus({ preventScroll: true });
      }
      locateButton.hidden = true;
    }
    showLocationFailure();
  }

  function journeySignature(journey) {
    if (!journey) return '';
    return journey.legs.map(function (leg) {
      return [visitTrips.get(leg.to).tripIndex, leg.from.stop, leg.from.min, leg.to.stop, leg.to.min].join(':');
    }).join('|');
  }

  function notesFor(journey) {
    return data.timetables.meta.notes.filter(function (note) {
      var noteStop = index.stopsByName[note.stop] || index.stopsById[note.stop];
      var stopId = noteStop ? noteStop.id : null;
      if (note.pattern !== null) {
        return journey.legs.some(function (leg) {
          if (leg.pattern !== note.pattern) return false;
          if (note.stop === null) return true;
          var visits = visitTrips.get(leg.to).visits;
          return visits.slice(visits.indexOf(leg.from), visits.indexOf(leg.to) + 1).some(function (visit) {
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
    if (wait) row.appendChild(element('p', timeEdited ? 'wait wait-at-time' : 'wait', wait));
    var times = element('p', 'journey-times time');
    var departure = engine.displayDep(journey.dep);
    times.appendChild(element('span', journey.dep.estimated ? 'estimated' : '', departure.text));
    times.appendChild(document.createTextNode(' → '));
    times.appendChild(element('span', journey.arr.estimated ? 'estimated' : '',
      (journey.arr.estimated ? '약 ' : '') + engine.fmt(journey.arr.min)));
    row.appendChild(times);
    var first = journey.legs[0];
    var minutes = journey.arr.min - departure.min;
    var duration = minutes === 0 ? '1분 미만' : minutes + '분';
    if (journey.dep.estimated || journey.arr.estimated) duration = '약 ' + duration;
    if (journey.legs.length === 2) {
      var second = journey.legs[1];
      var transfer = index.stopsById[first.to.stop].name;
      row.appendChild(routeLine(first, transfer + '까지 · ' + engine.fmt(first.to.min) + ' 도착'));
      row.appendChild(routeLine(second, transfer + '에서 ' + engine.fmt(second.from.min) + ' 출발(' +
        (second.from.min - first.to.min) + '분 기다림) · 모두 ' + duration));
    } else {
      row.appendChild(routeLine(first, '바로 가는 버스 · ' + duration));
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
      container.appendChild(element('p', 'early-warning', '정류장에 일찍 나가세요'));
    }
  }

  function renderLast(containerId, title, from, to) {
    var container = document.getElementById(containerId);
    container.replaceChildren(element('h2', '', title));
    container.appendChild(element('p', 'muted', from.name + ' → ' + to.name));
    var last = engine.lastJourneys(index, from.id, to.id);
    if (!last.overall) {
      container.appendChild(element('p', '', '갈아타기 한 번으로 갈 수 있는 버스가 없어요'));
      return;
    }
    addLastJourney(container, last.overall);
    if (last.direct && journeySignature(last.direct) !== journeySignature(last.overall)) {
      container.appendChild(element('p', 'direct-label', '직행 막차'));
      addLastJourney(container, last.direct);
    }
  }

  function renderLastBuses(from, to) {
    renderLast('last-outbound', '⚠ 오늘 마지막', from, to);
    renderLast('last-return', '↩ 돌아오는 막차', to, from);
    document.getElementById('last-buses').hidden = false;
  }

  function scrollToNextBus() {
    // Opening #timetable can precede the first location result.
    if (!timetableScrollPending || timetable.hidden || locatingOnOpen) return;
    timetableScrollPending = false;
    var next = timetableList.querySelector('.journey:not(.past)');
    if (next) next.scrollIntoView({ block: 'center' });
  }

  function renderTimetable(from, to, baseMin) {
    var day = engine.dayJourneys(index, from.id, to.id);
    day.forEach(function (journey) {
      var row = renderJourney(journey, 'li');
      if (engine.displayDep(journey.dep).min < baseMin) row.classList.add('past');
      timetableList.appendChild(row);
    });
    var next = timetableList.querySelector('.journey:not(.past)');
    if (next) next.querySelector('.journey-times').prepend('▶ 다음 ');
    renderLastBuses(from, to);
    scrollToNextBus();
  }

  function updateMarkers(from, to) {
    if (!hasValidMapView()) return;
    var zoom = map.getZoom();
    var radius = zoom < 12 ? 4 : (zoom < 13 ? 6 : 8);
    var styles = getComputedStyle(document.documentElement);
    var fg = styles.getPropertyValue('--fg').trim();
    var surface = styles.getPropertyValue('--surface').trim();
    var muted = styles.getPropertyValue('--muted').trim();
    var accent = styles.getPropertyValue('--accent').trim();
    markers.forEach(function (marker, id) {
      var departure = from && from.id === id;
      var destination = to && to.id === id;
      var target = tapTargets.get(id);
      var visible = zoom >= 12 || hubs.has(id) || departure || destination;
      if (!visible) {
        if (map.hasLayer(marker)) map.removeLayer(marker);
        if (map.hasLayer(target)) map.removeLayer(target);
        return;
      }
      if (!map.hasLayer(target)) target.addTo(map);
      if (!map.hasLayer(marker)) marker.addTo(map);
      marker.setStyle({
        color: destination ? accent : (departure ? surface : muted),
        fillColor: departure ? fg : surface, fillOpacity: 1,
        weight: destination ? 4 : (departure ? 3 : 1.5),
        radius: departure || destination ? radius + 2 : radius
      });
      marker.unbindTooltip();
      if (departure || destination) {
        var label = (departure && destination ? '출발·도착' : (departure ? '출발' : '도착')) + ' · ' + index.stopsById[id].name;
        marker.bindTooltip(element('span', '', label), { permanent: true, direction: 'top', offset: [0, -10], opacity: 1 });
        marker.bringToFront();
      }
    });
  }

  function showResultStatus(message) {
    status.textContent = message;
    summary.textContent = message;
    notice('timetable-status', message);
  }

  function updateResults() {
    // A delayed location result must not scroll the rider away from the planner.
    if (!planner.hidden) timetableScrollPending = false;
    var from = resolveInput(fromInput);
    var to = resolveInput(toInput);
    var origin = from ? from.name : '출발 정류장';
    if (from && locationDistance) origin = '📍 ' + origin + '(' + locationDistance + ')';
    document.getElementById('summary').textContent = origin + ' → ' + (to ? to.name : '도착 정류장');
    directions.hidden = !from || !from.located;
    if (directions.hidden) directions.removeAttribute('href');
    else directions.href = engine.kakaoDirectionsUrl(from);
    journeyList.replaceChildren();
    timetableList.replaceChildren();
    document.getElementById('last-buses').hidden = true;
    notice('timetable-status', '');
    tomorrow.replaceChildren();
    tomorrow.hidden = true;
    count.textContent = '';
    status.textContent = '';
    status.hidden = false;
    updateMarkers(from, to);
    var missingLocations = [from, to].filter(function (stop) { return stop && !stop.located; });
    notice('selection-notice', missingLocations.length ?
      missingLocations.map(function (stop) { return stop.name; }).join('·') + ': 위치 미확인 정류장이에요. 시간표로 경로를 찾아요.' : '');
    if (!from || !to) {
      if (!from && locatingOnOpen) showResultStatus('내 위치를 확인하고 있어요');
      else showResultStatus(!from ? '출발 정류장을 골라 주세요' : '가고 싶은 정류장을 골라 주세요');
      return;
    }
    if (from.id === to.id) {
      showResultStatus('출발과 도착이 같아요');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(timeInput.value)) {
      showResultStatus('출발 시각을 골라 주세요.');
      return;
    }
    var baseMin = engine.toMin(timeInput.value);
    renderTimetable(from, to, baseMin);
    // Prune before applying the eight-card limit so duplicate arrivals do not consume rows.
    var candidates = engine.findJourneys(index, from.id, to.id, baseMin, { limit: Infinity });
    var firstDeparture;
    for (var journey of engine.pruneJourneys(index, candidates)) {
      var minutes = engine.waitMinutes(journey.dep, baseMin);
      if (!Number.isFinite(minutes) || minutes < 0) continue;
      if (!firstDeparture) firstDeparture = engine.displayDep(journey.dep).text;
      var wait = engine.formatWait(minutes, journey.dep.estimated, baseMin, !timeEdited);
      journeyList.appendChild(renderJourney(journey, 'li', wait));
      if (journeyList.children.length === 8) break;
    }
    var total = journeyList.children.length;
    if (total) {
      status.hidden = true;
      count.textContent = total + '개 경로';
      summary.textContent = to.name + ' 행 버스 ' + total + '개, 첫 버스 ' + firstDeparture;
      return;
    }
    var first = engine.firstJourney(index, from.id, to.id);
    if (!first) {
      showResultStatus('갈아타기 한 번으로 갈 수 있는 버스가 없어요');
      status.appendChild(element('span', 'notice', ' 남해공용터미널이나 지족을 중간 도착지로 골라 나누어 찾아보세요.'));
      return;
    }
    showResultStatus('오늘 남은 버스가 없어요');
    summary.textContent = status.textContent + '. 내일 첫차 ' + engine.displayDep(first.dep).text;
    tomorrow.hidden = false;
    tomorrow.appendChild(element('h2', '', '내일 첫차'));
    tomorrow.appendChild(renderJourney(first));
  }

  function stopsChanged(input, action) {
    // No single input means both were changed by a swap or setStops.
    if (!input || input === fromInput) {
      finishLocationRequest();
      locationDistance = '';
      pendingMapStop = null;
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
    if (map) map.closePopup();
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
      var option = element('div', 'stack');
      option.id = list.id + '-' + i;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.appendChild(element('strong', '', match.stop.name));
      option.appendChild(element('span', 'muted', match.stop.lines.join('·')));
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

  function stopPopup(stop) {
    var popup = element('div', 'stack');
    popup.appendChild(element('strong', 'popup-name', stop.name));
    popup.appendChild(element('p', 'popup-lines', stop.lines.join(' · ')));
    var actions = element('div', 'popup-actions');
    [['출발로', fromInput, 'from'], ['도착으로', toInput, 'to']].forEach(function (choice) {
      var button = element('button', '', choice[0]);
      button.type = 'button';
      button.id = 'popup-' + choice[2] + '-' + stop.id;
      button.addEventListener('click', function () { selectStop(choice[1], stop); });
      actions.appendChild(button);
    });
    popup.appendChild(actions);
    var link = element('a', '', 'OpenStreetMap에서 보기');
    link.href = 'https://www.openstreetmap.org/?mlat=' + stop.lat + '&mlon=' + stop.lng + '#map=17/' + stop.lat + '/' + stop.lng;
    link.target = '_blank';
    link.rel = 'noopener';
    popup.appendChild(link);
    return popup;
  }

  function hasMapSize() {
    if (!map || document.getElementById('map').hidden) return false;
    var size = map.getSize();
    return Number.isFinite(size.x) && Number.isFinite(size.y) && size.x > 0 && size.y > 0;
  }

  function hasValidMapView() {
    return map && map._loaded && Number.isFinite(map.getZoom()) && hasMapSize();
  }

  function fitMap() {
    if (!map || !bounds || !bounds.isValid()) return;
    fitPending = true;
    if (!hasMapSize()) return;
    // Clear before fitBounds emits zoomend so callback recovery can re-arm it.
    fitPending = false;
    map.fitBounds(bounds, { padding: [24, 24], animate: false });
  }

  function recoverMapView(error) {
    console.error('Map callback failed:', error);
    fitPending = true;
    if (recoveringMap) return;
    recoveringMap = true;
    try {
      map.setView(bounds.getCenter(), 10, { animate: false });
    } catch (resetError) {
      console.error('Map recovery failed:', resetError);
    } finally {
      recoveringMap = false;
      fitPending = true;
    }
  }

  function resizeMap() {
    try {
      if (!map) return;
      // getSize can still cache the old zero size until invalidateSize runs.
      var container = map.getContainer();
      if (container.clientWidth <= 0 || container.clientHeight <= 0) return;
      map.invalidateSize({ animate: false });
      if (fitPending) {
        fitMap();
        updateMarkers(resolveInput(fromInput), resolveInput(toInput));
      }
      showLocatedStop();
    } catch (error) {
      recoverMapView(error);
    }
  }

  function showLocatedStop() {
    if (!pendingMapStop || !hasValidMapView()) return;
    var stop = pendingMapStop;
    pendingMapStop = null;
    map.setView([stop.lat, stop.lng], 14, { animate: !reducedMotion.matches });
    markers.get(stop.id).openPopup();
  }

  function showMap() {
    if (!window.L) {
      mapUnavailable('지도를 불러오지 못했어요. 정류장 이름으로 경로를 찾아 주세요.');
      return;
    }
    try {
      if (!map) {
        initMap();
        updateMarkers(resolveInput(fromInput), resolveInput(toInput));
        showLocatedStop();
      } else {
        fitPending = true;
        resizeMap();
      }
    } catch (error) {
      mapUnavailable('지도를 표시하지 못했어요. 정류장 이름으로 경로를 찾아 주세요.');
      console.error('Map initialization failed:', error);
    }
  }

  function mapUnavailable(message) {
    document.getElementById('fit-map').hidden = true;
    document.getElementById('map-caption').hidden = true;
    document.getElementById('bus-map').hidden = true;
    document.getElementById('osm-attribution').hidden = true;
    notice('map-notice', message);
  }

  function showPlaceLabels() {
    if (placeLabels) return;
    placeLabels = window.L.layerGroup();
    places.forEach(function (place) {
      var stop = data.stops.find(function (stop) { return stop.id === place.id; });
      if (!stop || !stop.located) return;
      var text = element('span', '', place.label);
      window.L.marker([stop.lat, stop.lng], {
        icon: window.L.divIcon({
          className: 'place-label', html: text, iconSize: [76, 22], iconAnchor: [38, -12]
        }),
        interactive: false, keyboard: false
      }).addTo(placeLabels);
    });
    placeLabels.addTo(map);
  }

  function setupMarkerKeyboard(marker, stop) {
    var path = marker.getElement();
    if (!path) return;
    path.setAttribute('tabindex', '0');
    path.setAttribute('role', 'button');
    path.setAttribute('aria-label', stop.name + ' 정류장 · 출발·도착 선택');
    path.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        marker.openPopup();
      }
    });
  }

  function initMap() {
    bounds = window.L.latLngBounds(locatedStops.map(function (stop) { return [stop.lat, stop.lng]; }));
    map = window.L.map('bus-map', {
      zoomControl: false, attributionControl: false,
      zoomAnimation: !reducedMotion.matches, fadeAnimation: !reducedMotion.matches,
      markerZoomAnimation: !reducedMotion.matches
    });
    map.setView(bounds.getCenter(), 10, { animate: false });
    window.L.control.zoom({ position: 'topright', zoomInTitle: '확대', zoomOutTitle: '축소' }).addTo(map);
    fitMap();
    // Keep invisible tap targets below all visible stop markers and route lines.
    map.createPane('stopTapPane').style.zIndex = 399;
    var seen = new Set();
    Object.keys(data.timetables.patterns).forEach(function (id) {
      var pattern = data.timetables.patterns[id];
      var sequence = pattern.stops.map(function (name) { return index.stopsByName[name].id; });
      var forward = JSON.stringify(sequence);
      var reverse = JSON.stringify(sequence.slice().reverse());
      var key = forward < reverse ? forward : reverse;
      if (seen.has(key)) return;
      seen.add(key);
      var coordinates = sequence.map(function (stopId) { return index.stopsById[stopId]; })
        .filter(function (stop) { return stop.located; })
        .map(function (stop) { return [stop.lat, stop.lng]; });
      if (coordinates.length > 1) window.L.polyline(coordinates, { color: pattern.color, weight: 3, opacity: 0.65, interactive: false }).addTo(map);
    });
    locatedStops.forEach(function (stop) {
      var marker = window.L.circleMarker([stop.lat, stop.lng], { radius: 4 });
      marker.bindPopup(function () { return stopPopup(stop); }, { maxWidth: 285 });
      marker.on('add', function () { setupMarkerKeyboard(marker, stop); });
      var target = window.L.circleMarker([stop.lat, stop.lng], {
        pane: 'stopTapPane', radius: 22, stroke: false, fill: true, fillOpacity: 0
      });
      target.on('click', function () { marker.openPopup(); });
      target.on('add', function () {
        var path = target.getElement();
        if (path) {
          path.setAttribute('tabindex', '-1');
          path.setAttribute('aria-hidden', 'true');
        }
      });
      markers.set(stop.id, marker);
      tapTargets.set(stop.id, target);
    });
    map.on('zoomend', function () {
      try {
        if (recoveringMap || !hasValidMapView()) return;
        updateMarkers(resolveInput(fromInput), resolveInput(toInput));
      } catch (error) {
        recoverMapView(error);
      }
    });
    document.getElementById('map-caption').textContent = inViewer ?
      '정류장 선택 · 배경 지도 없이 노선만 표시해요' : '정류장을 눌러 출발·도착 선택';
    if (inViewer) {
      showPlaceLabels();
    } else {
      tileLayer = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      });
      var tileFailures = 0;
      tileLayer.on('tileerror', function () {
        try {
          tileFailures += 1;
          if (tileFailures > 5 && map.hasLayer(tileLayer)) {
            map.removeLayer(tileLayer);
            showPlaceLabels();
            document.getElementById('osm-attribution').hidden = true;
            document.getElementById('map-caption').textContent = '정류장 선택 · 배경 지도 없이 노선만 표시해요';
            notice('map-notice', '배경 지도를 불러오지 못해 노선과 정류장만 표시해요.');
          }
        } catch (error) {
          recoverMapView(error);
        }
      });
      tileLayer.addTo(map);
      document.getElementById('osm-attribution').hidden = false;
    }
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resizeMap).observe(document.getElementById('bus-map'));
    }
    window.addEventListener('resize', resizeMap);
  }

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
  togglePlanner.addEventListener('click', function () {
    updatePlanner('toggle');
  });
  document.getElementById('open-settings').addEventListener('click', function () { settings.showModal(); });
  document.getElementById('close-settings').addEventListener('click', function () { settings.close(); });
  sizeButtons.forEach(function (button) {
    button.addEventListener('click', function () { applyFontSize(button.dataset.size); });
  });
  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () {
      var name = tab.getAttribute('aria-controls');
      location.hash = name;
      showPage(name);
    });
    tab.addEventListener('keydown', function (event) {
      var next;
      if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  });
  window.addEventListener('hashchange', showHashPage);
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
      updateResults();
    });
  });
  document.getElementById('swap-stops').addEventListener('click', function () {
    closeSuggestions();
    var previous = fromInput.value;
    fromInput.value = toInput.value;
    toInput.value = previous;
    stopsChanged(null, 'pick');
  });
  document.getElementById('time-now').addEventListener('click', function () {
    timeEdited = false;
    updateRefreshTimer();
    refresh();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !timeEdited) refresh();
  });
  document.getElementById('fit-map').addEventListener('click', fitMap);
  locateButton.addEventListener('click', function () {
    if (locateButton.getAttribute('aria-disabled') !== 'true') requestLocation();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    updateMarkers(resolveInput(fromInput), resolveInput(toInput));
  });
  window.NamhaeBus.app = {
    showPage: showPage,
    applyFontSize: applyFontSize,
    setClock: setClock,
    setStops: setStops,
    useLocation: useLocation,
    locationFailed: locationFailed,
    refresh: refresh,
    startup: startup
  };
  startup();
})();
