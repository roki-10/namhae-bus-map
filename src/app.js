(function () {
  'use strict';

  var engine = window.NamhaeBus.engine;
  var data = window.NAMHAE_DATA;
  var index = engine.buildIndex(data.timetables, data.stops);
  var inViewer = !!(window.claude && typeof window.claude.use === 'function');
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var fromInput = document.getElementById('from-stop');
  var toInput = document.getElementById('to-stop');
  var timeInput = document.getElementById('departure-time');
  var timeEdited = false;
  var clock = nowInSeoul;
  var nowPage = document.getElementById('now');
  var timetablePage = document.getElementById('timetable');
  var nowTab = document.getElementById('tab-now');
  var timetableTab = document.getElementById('tab-timetable');
  var settings = document.getElementById('settings');
  var fontSizeKey = 'namhae-bus.fontSize';
  var fontSizes = ['normal', 'large', 'larger', 'largest'];
  var journeyList = document.getElementById('journey-list');
  var timetableList = document.getElementById('timetable-list');
  var status = document.getElementById('result-status');
  var summary = document.getElementById('results-summary');
  var count = document.getElementById('result-count');
  var tomorrow = document.getElementById('tomorrow-first');
  var lastBuses = document.getElementById('last-buses');
  var locateButton = document.getElementById('locate-me');
  var directionsLink = document.getElementById('kakao-directions');
  var noRouteMessage = '갈아타기 한 번으로 갈 수 있는 버스가 없어요. 남해공용터미널이나 지족을 중간 도착지로 골라 나누어 찾아보세요.';
  var userLocation = null;
  var locationMarker = null;
  var markers = new Map();
  var tapTargets = new Map();
  var places = [
    { label: '남해읍', id: '남해공용터미널' },
    { label: '이동', id: '이동' },
    { label: '상주', id: '상주' },
    { label: '미조', id: '본촌' },
    { label: '지족', id: '지족' },
    { label: '창선', id: '수산' },
    { label: '삼천포', id: '부두주차장' },
    { label: '설천', id: '문항' },
    { label: '남면', id: '당항(남면)' },
    { label: '서면', id: '서상마을앞' },
    { label: '고현', id: '대사정류소' },
    { label: '은점', id: '은점' }
  ];
  var hubs = new Set(places.map(function (place) { return place.id; }));
  var routesByStop = new Map();
  var placeLabels = null;
  var visitTrips = index.visitTrips;
  var pairCache = new Map();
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

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function notice(id, text) {
    var node = document.getElementById(id);
    setText(node, text);
    var hidden = !text;
    if (node.hidden !== hidden) node.hidden = hidden;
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

  function setClock(fn) {
    clock = fn;
  }

  function refresh() {
    if (!timeEdited) timeInput.value = clock();
    updateResults();
  }

  function refreshLiveMinute() {
    if (timeEdited || document.hidden) return;
    var time = clock();
    if (time === timeInput.value) return;
    timeInput.value = time;
    updateResults();
  }

  function showPage(name) {
    var isTimetable = name === 'timetable';
    var openingTimetable = isTimetable && timetablePage.hidden;
    nowPage.hidden = isTimetable;
    timetablePage.hidden = !isTimetable;
    nowTab.removeAttribute('aria-current');
    timetableTab.removeAttribute('aria-current');
    (isTimetable ? timetableTab : nowTab).setAttribute('aria-current', 'page');
    if (!isTimetable) resizeMap();
    refresh();
    if (openingTimetable) {
      var next = timetableList.querySelector('.journey-next');
      if (next) next.parentElement.scrollIntoView({ block: 'nearest' });
    }
  }

  function showPageFromHash() {
    showPage(window.location.hash.slice(1));
  }

  function renderFontSize(value) {
    if (fontSizes.indexOf(value) === -1) value = 'normal';
    document.documentElement.dataset.fontSize = value;
    settings.querySelector('input[value="' + value + '"]').checked = true;
    return value;
  }

  function applyFontSize(value) {
    var applied = renderFontSize(value);
    try {
      window.localStorage.setItem(fontSizeKey, applied);
    } catch (error) {
      // The root retains the selection when storage is unavailable.
    }
  }

  function uniqueJourneys(journeys) {
    return engine.pruneJourneys(index, journeys).slice(0, 8);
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

  function renderJourney(journey, tag, waitText) {
    var row = element(tag || 'div', 'journey');
    var details = row;
    if (waitText) {
      var wait = element('p', 'journey-wait time', waitText);
      if (timeEdited) wait.classList.add('journey-wait-chosen');
      row.appendChild(wait);
      details = element('div');
      row.appendChild(details);
    }
    var times = element('p', 'journey-times time');
    times.appendChild(element('span', journey.dep.estimated ? 'estimated' : '', engine.displayDep(journey.dep).text));
    times.appendChild(document.createTextNode(' → '));
    times.appendChild(element('span', journey.arr.estimated ? 'estimated' : '',
      (journey.arr.estimated ? '약 ' : '') + engine.fmt(journey.arr.min)));
    details.appendChild(times);
    var routeText = journey.legs[0].route + '번';
    if (journey.legs.length === 2) {
      var first = journey.legs[0];
      var second = journey.legs[1];
      routeText += ' → ' + index.stopsById[first.to.stop].name + '에서 갈아타기(' +
        (second.from.min - first.to.min) + '분 대기) → ' + second.route + '번';
    } else {
      routeText += ' 직행';
    }
    details.appendChild(element('p', 'journey-route', routeText));
    var duration = Math.round(journey.arr.min - engine.displayDep(journey.dep).min);
    details.appendChild(element('p', 'journey-duration', duration === 0 ? '소요 1분 미만' : '소요 ' + duration + '분'));
    var notes = notesFor(journey);
    if (notes.length) {
      var list = element('ul', 'journey-notes');
      notes.forEach(function (note) { list.appendChild(element('li', '', note.text)); });
      details.appendChild(list);
    }
    return row;
  }

  function renderTimetable(from, to, message) {
    timetableList.replaceChildren();
    if (message) {
      notice('timetable-status', message);
      return;
    }
    var journeys = engine.dayJourneys(index, from.id, to.id);
    if (!journeys.length) {
      notice('timetable-status', noRouteMessage);
      return;
    }
    var baseMin = engine.toMin(timeInput.value);
    var hasNext = false;
    journeys.forEach(function (journey, i) {
      var row = renderJourney(journey, 'li');
      if (engine.waitMinutes(journey.dep, baseMin) === null) {
        row.classList.add('past');
        row.prepend(element('span', 'journey-past', '지남'));
      } else if (!hasNext) {
        var next = element('span', 'journey-next');
        var visibleLabel = element('span', '', '▶다음');
        visibleLabel.setAttribute('aria-hidden', 'true');
        next.append(visibleLabel, element('span', 'visually-hidden', '다음 버스'));
        row.prepend(next);
        hasNext = true;
      }
      if (i === journeys.length - 1) row.appendChild(element('span', 'journey-last', '오늘 막차'));
      timetableList.appendChild(row);
    });
    notice('timetable-status', hasNext ? '' : '오늘 남은 버스가 없어요');
  }

  function pairInfo(from, to) {
    var key = JSON.stringify([from, to]);
    if (!pairCache.has(key)) {
      pairCache.set(key, {
        first: engine.firstJourney(index, from, to),
        last: engine.lastJourneys(index, from, to)
      });
    }
    return pairCache.get(key);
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
    var last = pairInfo(from.id, to.id).last;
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

  function updateMarkers(from, to) {
    if (nowPage.hidden || !hasValidMapView()) return;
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
        radius: departure ? radius + 4 : (destination ? radius + 2 : radius)
      });
      marker.unbindTooltip();
      if (departure || destination) {
        var label = (departure && destination ? '출발·도착' : (departure ? '출발' : '도착')) + ' · ' + index.stopsById[id].name;
        marker.bindTooltip(element('span', '', label), { permanent: true, direction: 'top', offset: [0, -10], opacity: 1 });
        marker.bringToFront();
      }
    });
    updateLocationMarker();
  }

  function updateLocationMarker() {
    if (!userLocation) {
      if (locationMarker) map.removeLayer(locationMarker);
      locationMarker = null;
      return;
    }
    var point = userLocation.point;
    if (locationMarker) {
      locationMarker.setLatLng([point.lat, point.lng]);
    } else {
      locationMarker = window.L.circleMarker([point.lat, point.lng], {
        className: 'user-location', radius: 15, weight: 2, fillOpacity: 0.2, interactive: false
      }).addTo(map);
    }
    locationMarker.bringToBack();
  }

  function updateDepartureDetails(from) {
    var hasLocation = from && from.located;
    directionsLink.hidden = !hasLocation;
    if (hasLocation) directionsLink.href = engine.kakaoDirectionsUrl(from);
    else directionsLink.removeAttribute('href');

    if (!userLocation) {
      notice('location-distance', '');
      return;
    }
    var nearest = userLocation.nearest;
    var isNearest = from && from.id === nearest.stop.id;
    var km = isNearest ? nearest.km : (hasLocation ? engine.distanceKm(userLocation.point, from) : null);
    notice('location-distance', km === null ? '' : '내 위치에서 ' + engine.formatDistance(km));
    notice('location-notice', isNearest && km > 1 ? '가까운 정류장이 멀어요. 정류장을 직접 골라 주세요' : '');
  }

  function updateResults() {
    var from = resolveInput(fromInput);
    var to = resolveInput(toInput);
    journeyList.replaceChildren();
    tomorrow.replaceChildren();
    tomorrow.hidden = true;
    lastBuses.hidden = true;
    count.textContent = '';
    status.hidden = false;
    updateDepartureDetails(from);
    updateMarkers(from, to);
    var missingLocations = [from, to].filter(function (stop) { return stop && !stop.located; });
    notice('selection-notice', missingLocations.length ?
      missingLocations.map(function (stop) { return stop.name; }).join('·') + ': 위치 미확인 정류장이에요. 시간표로 경로를 찾아요.' : '');
    var message = '';
    if (!from || !to) {
      message = '출발과 도착 정류장을 목록에서 골라 주세요.';
    } else if (from.id === to.id) {
      message = '출발과 도착이 같아요';
    } else if (!/^\d{2}:\d{2}$/.test(timeInput.value)) {
      message = '출발 시각을 골라 주세요.';
    }
    if (!timetablePage.hidden) renderTimetable(from, to, message);
    if (message) {
      status.textContent = message;
      setText(summary, message);
      return;
    }
    var info = pairInfo(from.id, to.id);
    if (!info.first) {
      status.textContent = noRouteMessage;
      setText(summary, noRouteMessage);
      return;
    }
    // Ask for all candidates first, so duplicate arrivals do not consume the eight rows.
    var baseMin = engine.toMin(timeInput.value);
    var journeys = uniqueJourneys(engine.findJourneys(index, from.id, to.id, baseMin, { limit: Infinity, dedupe: 'boarding' }));
    if (journeys.length) {
      status.hidden = true;
      count.textContent = journeys.length + '개 경로';
      setText(summary, to.name + ' 행 버스 ' + journeys.length + '개, 첫 버스 ' + engine.displayDep(journeys[0].dep).text);
      journeys.forEach(function (journey) {
        var wait = engine.waitMinutes(journey.dep, baseMin);
        var waitText = engine.formatWait(wait, journey.dep.estimated, baseMin, !timeEdited);
        journeyList.appendChild(renderJourney(journey, 'li', waitText));
      });
    } else {
      status.textContent = '오늘 남은 버스가 없어요';
      setText(summary, status.textContent + '. 내일 첫차 ' + engine.displayDep(info.first.dep).text);
      tomorrow.hidden = false;
      tomorrow.appendChild(element('h2', '', '내일 첫차'));
      tomorrow.appendChild(renderJourney(info.first));
    }
    lastBuses.hidden = false;
    renderLast('last-outbound', '⚠ 오늘 마지막', from, to);
    renderLast('last-return', '↩ 돌아오는 막차', to, from);
  }

  function selectStop(input, stop) {
    input.value = stopLabel(stop);
    refresh();
    if (map) map.closePopup();
    if (!window.matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true });
  }

  function locationFailed(error) {
    var denied = error && error.code === 1;
    userLocation = null;
    locateButton.disabled = false;
    if (denied) locateButton.hidden = true;
    notice('location-notice', denied ? '위치 권한이 꺼져 있어요. 출발 정류장을 이름으로 골라 주세요.' :
      '위치를 확인하지 못했어요. 다시 시도해 주세요.');
    refresh();
  }

  function useLocation(point) {
    var nearest = engine.nearestStop(locatedStops, point);
    if (!nearest) {
      locationFailed();
      return;
    }
    userLocation = { point: point, nearest: nearest };
    selectStop(fromInput, nearest.stop);
    if (nowPage.hidden || !hasValidMapView()) return;
    var stopPoint = [nearest.stop.lat, nearest.stop.lng];
    if (nearest.km > 1) {
      map.setView(stopPoint, 14, { animate: !reducedMotion.matches });
    } else {
      map.fitBounds([stopPoint, [point.lat, point.lng]], {
        padding: [32, 40], maxZoom: 14, animate: !reducedMotion.matches
      });
    }
  }

  function stopPopup(stop) {
    var popup = element('div');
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
    var link = element('a', 'map-popup-link', 'OpenStreetMap에서 보기');
    link.href = 'https://www.openstreetmap.org/?mlat=' + stop.lat + '&mlon=' + stop.lng + '#map=17/' + stop.lat + '/' + stop.lng;
    link.target = '_blank';
    link.rel = 'noopener';
    popup.appendChild(link);
    return popup;
  }

  function hasMapSize() {
    if (!map) return false;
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
    map.fitBounds(bounds, { padding: [32, 40], animate: false });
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
    } catch (error) {
      recoverMapView(error);
    }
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
    if (!window.L) {
      document.getElementById('fit-map').hidden = true;
      notice('map-notice', '지도를 불러오지 못했어요. 정류장 이름으로 경로를 찾아 주세요.');
      return;
    }
    bounds = window.L.latLngBounds(locatedStops.map(function (stop) { return [stop.lat, stop.lng]; }));
    map = window.L.map('map', {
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
        pane: 'stopTapPane', radius: 11, stroke: false, fill: true, fillOpacity: 0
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
      var attribution = window.L.control.attribution({ prefix: false }).addTo(map);
      tileLayer = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
      });
      var tileFailures = 0;
      tileLayer.on('tileerror', function () {
        try {
          tileFailures += 1;
          if (tileFailures > 5 && map.hasLayer(tileLayer)) {
            map.removeLayer(tileLayer);
            showPlaceLabels();
            attribution.remove();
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
      new ResizeObserver(resizeMap).observe(document.getElementById('map'));
    }
    window.addEventListener('resize', resizeMap);
  }

  data.stops.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); }).forEach(function (stop) {
    var option = element('option');
    option.value = stopLabel(stop);
    document.getElementById('stop-options').appendChild(option);
  });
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
  document.getElementById('planner').addEventListener('submit', function (event) { event.preventDefault(); });
  [fromInput, toInput, timeInput].forEach(function (input) {
    ['input', 'change'].forEach(function (type) {
      input.addEventListener(type, function () {
        if (input === timeInput) timeEdited = true;
        updateResults();
      });
    });
  });
  document.getElementById('swap-stops').addEventListener('click', function () {
    var previous = fromInput.value;
    fromInput.value = toInput.value;
    toInput.value = previous;
    updateResults();
  });
  document.getElementById('time-now').addEventListener('click', function () {
    timeEdited = false;
    refresh();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !timeEdited) refresh();
  });
  nowTab.addEventListener('click', function () { window.location.hash = '#now'; });
  timetableTab.addEventListener('click', function () { window.location.hash = '#timetable'; });
  window.addEventListener('hashchange', showPageFromHash);
  document.getElementById('open-settings').addEventListener('click', function () {
    settings.showModal();
  });
  settings.addEventListener('change', function (event) {
    if (event.target.name === 'font-size') applyFontSize(event.target.value);
  });
  document.getElementById('fit-map').addEventListener('click', fitMap);
  locateButton.addEventListener('click', function () {
    if (locateButton.hidden || locateButton.disabled) return;
    locateButton.disabled = true;
    navigator.geolocation.getCurrentPosition(function (position) {
      locateButton.disabled = false;
      useLocation({ lat: position.coords.latitude, lng: position.coords.longitude });
    }, locationFailed, { timeout: 10000, maximumAge: 60000, enableHighAccuracy: false });
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    updateMarkers(resolveInput(fromInput), resolveInput(toInput));
  });
  var savedFontSize;
  try {
    savedFontSize = window.localStorage.getItem(fontSizeKey);
  } catch (error) {
    // Start at the default when storage is unavailable.
  }
  renderFontSize(savedFontSize);
  // Render the planner independently so a blocked CDN cannot prevent a search.
  showPageFromHash();
  locateButton.hidden = inViewer || !navigator.geolocation || !locatedStops.length;
  if (locateButton.hidden) {
    notice('location-notice', '내 위치를 사용할 수 없어요. 출발 정류장을 이름으로 골라 주세요.');
  }
  try {
    initMap();
    updateMarkers(resolveInput(fromInput), resolveInput(toInput));
  } catch (error) {
    document.getElementById('fit-map').hidden = true;
    notice('map-notice', '지도를 표시하지 못했어요. 정류장 이름으로 경로를 찾아 주세요.');
    console.error('Map initialization failed:', error);
  }
  window.NamhaeBus.app = {
    showPage: showPage,
    applyFontSize: applyFontSize,
    setClock: setClock,
    refresh: refresh,
    tick: refreshLiveMinute,
    useLocation: useLocation
  };
  window.setInterval(refreshLiveMinute, 30000);
})();
