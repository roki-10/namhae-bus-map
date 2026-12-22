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

  // Printed aliases resolve to the original, canonical stop objects.
  function indexStopsByName(stops) {
    var index = Object.create(null);
    for (var i = 0; i < stops.length; i++) {
      var stop = stops[i];
      for (var j = 0; j < stop.aliases.length; j++) {
        var alias = stop.aliases[j];
        if (Object.prototype.hasOwnProperty.call(index, alias) && index[alias] !== stop) {
          throw new Error('Duplicate stop alias: ' + alias);
        }
        index[alias] = stop;
      }
    }
    return index;
  }

  function stopSearchText(text) {
    return text.trim().replace(/[\s·]/g, '').replace(/[A-Z]/g, function (letter) {
      return letter.toLowerCase();
    });
  }

  function syllableInitial(character) {
    var initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
    var code = character.charCodeAt(0);
    if (code < 0xAC00 || code > 0xD7A3) return '';
    return initials[Math.floor((code - 0xAC00) / 588)];
  }

  function hangulInitials(name) {
    var result = '';
    for (var i = 0; i < name.length; i++) result += syllableInitial(name[i]);
    return result;
  }

  function initialSubsequence(initials, text) {
    if (initials[0] !== text[0]) return false;
    var next = 1;
    for (var i = 1; i < initials.length && next < text.length; i++) {
      if (initials[i] === text[next]) next++;
    }
    return next === text.length;
  }

  // Hangul syllables have 21 vowels, each with 28 possible endings.
  var vowelExtensions = { 8: [9, 10, 11], 13: [14, 15, 16], 18: [19] }; // ㅗ, ㅜ, ㅡ
  var endings = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ',
    'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  function composingSyllable(name, pos, last) {
    var typed = last.charCodeAt(0) - 0xAC00;
    if (typed < 0) return true; // A lone initial already matched.
    var target = name.charCodeAt(pos) - 0xAC00;
    var vowel = Math.floor(typed / 28) % 21;
    var nextVowel = Math.floor(target / 28) % 21;
    var ending = endings[typed % 28];
    if (vowel !== nextVowel) return !ending && (vowelExtensions[vowel] || []).includes(nextVowel);
    var nextEnding = endings[target % 28];
    if (nextEnding.startsWith(ending)) return true;
    // The last consonant can move to the next syllable when its vowel arrives.
    return nextEnding === ending.slice(0, -1) && pos + 1 < name.length &&
      syllableInitial(name[pos + 1]) === ending.slice(-1);
  }

  function composingPosition(name, stem, initial, last) {
    if (!initial) return -1;
    for (var i = 0; i + stem.length < name.length; i++) {
      var pos = i + stem.length;
      if (name.startsWith(stem, i) && syllableInitial(name[pos]) === initial &&
          composingSyllable(name, pos, last)) return i;
    }
    return -1;
  }

  // After the first mismatch, one replacement or one skipped character must suffice.
  function oneEditApart(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (i === a.length && i === b.length) return false;
    var j = i;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
    return a.slice(i).join('') === b.slice(j).join('');
  }

  function suggestStops(stops, query, limit) {
    // Riders also spell 터미널 as 터미날 or leave 공용 out of the terminal name.
    var text = stopSearchText(query).replace(/터미날/g, '터미널').replace(/^남해터/, '남해공용터');
    if (!text) return [];
    if (limit === undefined) limit = 6;
    var chars = Array.from(text);
    var last = chars[chars.length - 1];
    var initial = /^[ㄱ-ㅎ]$/.test(last) ? last : syllableInitial(last);
    var stem = text.slice(0, -1);
    var consonants = /^[ㄱ-ㅎ]+$/.test(text);
    var seen = new Set();
    var matches = [];
    stops.forEach(function (stop) {
      if (seen.has(stop.id)) return;
      var name = stopSearchText(stop.name);
      var composing = composingPosition(name, stem, initial, last);
      var matched = stop.name;
      var score;
      if (name.startsWith(text)) score = 0;
      else if (composing === 0) score = 0.5;
      else if (name.includes(text)) score = 1;
      else if (composing > 0) score = 1.5;
      else {
        var alias = stop.aliases.find(function (value) { return stopSearchText(value).includes(text); });
        var initials = consonants ? hangulInitials(name) : '';
        if (alias) {
          score = 2;
          matched = alias;
        } else if (initials.includes(text)) score = 3;
        else if (initialSubsequence(initials, text)) score = 3.5;
        else if (chars.length >= 2 && oneEditApart(chars, Array.from(name))) score = 4;
        else return;
      }
      seen.add(stop.id);
      matches.push({ stop: stop, matched: matched, score: score });
    });
    matches.sort(function (a, b) {
      return a.score - b.score || a.stop.name.length - b.stop.name.length ||
        a.stop.name.localeCompare(b.stop.name, 'ko');
    });
    return matches.slice(0, limit).map(function (match) {
      return { stop: match.stop, matched: match.matched };
    });
  }

  function distanceKm(a, b) {
    var radians = Math.PI / 180;
    var dLat = (b.lat - a.lat) * radians;
    var dLng = (b.lng - a.lng) * radians;
    var sinLat = Math.sin(dLat / 2);
    var sinLng = Math.sin(dLng / 2);
    var hav = sinLat * sinLat + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * sinLng * sinLng;
    // Clamp floating point drift at the haversine domain boundaries.
    hav = Math.max(0, Math.min(1, hav));
    return 6371 * 2 * Math.atan2(Math.sqrt(hav), Math.sqrt(1 - hav));
  }

  function formatDistance(km) {
    // Convert to metres first so 0.145 km rounds up from exactly 145 m.
    var tensOfMeters = Math.round(km * 1000 / 10);
    if (tensOfMeters < 100) return '약 ' + Math.max(1, tensOfMeters) * 10 + 'm';
    var tenthsOfKm = Math.round(km * 10);
    if (tenthsOfKm < 100) return '약 ' + (tenthsOfKm / 10).toFixed(1) + 'km';
    return '약 ' + Math.round(km) + 'km';
  }

  function nearestStop(stops, point) {
    var nearest = null;
    stops.forEach(function (stop) {
      if (!stop.located) return;
      var km = distanceKm(point, stop);
      if (!nearest || km < nearest.km) nearest = { stop: stop, km: km };
    });
    return nearest;
  }

  function kakaoDirectionsUrl(stop) {
    return 'https://map.kakao.com/link/to/' + encodeURIComponent(stop.name) + ',' + stop.lat + ',' + stop.lng;
  }

  function expandTrip(trip, pattern, stopsByName) {
    var stops = [];
    var visits = [];
    var i;
    for (i = 0; i < pattern.stops.length; i++) {
      var name = pattern.stops[i];
      if (!Object.prototype.hasOwnProperty.call(stopsByName, name)) {
        throw new Error('Unknown stop: ' + name);
      }
      var stop = stopsByName[name];
      var estimated = trip.times[i] === null;
      stops.push(stop);
      visits.push({
        stop: stop.id,
        min: estimated ? null : toMin(trip.times[i]),
        estimated: estimated
      });
    }

    // Every untimed run has printed visits on both sides.
    var start = 0;
    for (var end = 1; end < visits.length; end++) {
      if (visits[end].estimated) continue;
      if (end > start + 1) {
        var useDistance = true;
        for (i = start; i <= end; i++) {
          if (!stops[i].located) useDistance = false;
        }

        var distances = [0];
        var total = 0;
        if (useDistance) {
          for (i = start + 1; i <= end; i++) {
            total += distanceKm(stops[i - 1], stops[i]);
            distances.push(total);
          }
        }
        useDistance = useDistance && total > 0;

        var ta = visits[start].min;
        var tb = visits[end].min;
        for (i = start + 1; i < end; i++) {
          var fraction = useDistance ? distances[i - start] / total : (i - start) / (end - start);
          visits[i].min = Math.round(ta + (tb - ta) * fraction);
        }
      }
      start = end;
    }
    return visits;
  }

  function displayDep(visit) {
    var min = visit.estimated ? visit.min - 2 : visit.min;
    return { text: (visit.estimated ? '약 ' : '') + fmt(min), min: min };
  }

  function waitMinutes(visit, baseMin) {
    var minutes = displayDep(visit).min - baseMin;
    return minutes < 0 ? null : minutes;
  }

  function formatWait(minutes, estimated, baseMin, baseIsNow) {
    var prefix = baseIsNow ? '' : fmt(baseMin) + ' 기준 ';
    if (minutes === 0) return prefix + '곧 출발';
    var hours = Math.floor(minutes / 60);
    var remainder = minutes % 60;
    var parts = [];
    if (hours) parts.push(hours + '시간');
    if (remainder) parts.push(remainder + '분');
    return prefix + (estimated ? '약 ' : '') + parts.join(' ') + (baseIsNow ? ' 남음' : '');
  }

  function buildIndex(timetables, stops) {
    var stopsByName = indexStopsByName(stops);
    var stopsById = Object.create(null);
    for (var i = 0; i < stops.length; i++) {
      stopsById[stops[i].id] = stops[i];
    }
    var trips = timetables.trips.map(function (trip, tripIndex) {
      var pattern = timetables.patterns[trip.pattern];
      return {
        tripIndex: tripIndex,
        pattern: trip.pattern,
        route: pattern.route,
        line: pattern.line,
        visits: expandTrip(trip, pattern, stopsByName)
      };
    });
    var through = (timetables.meta && timetables.meta.through) || [];
    through.forEach(function (rule) {
      var stop = stopsByName[rule.stop].id;
      var onward = trips.filter(function (trip) {
        return trip.pattern === rule.to && trip.visits[0].stop === stop;
      }).sort(function (a, b) { return a.visits[0].min - b.visits[0].min; });
      trips.forEach(function (trip) {
        var last = trip.visits[trip.visits.length - 1];
        if (trip.pattern !== rule.from || last.stop !== stop) return;
        trip.throughTrip = onward.find(function (next) { return next.visits[0].min >= last.min; });
      });
    });
    var visitTrips = new Map();
    trips.forEach(function (trip) {
      trip.visits.forEach(function (visit) { visitTrips.set(visit, trip); });
    });
    return { stopsByName: stopsByName, stopsById: stopsById, trips: trips, visitTrips: visitTrips };
  }

  function resolveStopId(index, name) {
    var stop = index.stopsById[name] || index.stopsByName[name];
    return stop ? stop.id : null;
  }

  function changes(journey) {
    return journey.through ? 0 : journey.legs.length - 1;
  }

  function compareJourneys(a, b) {
    return a.arr.min - b.arr.min || displayDep(b.dep).min - displayDep(a.dep).min ||
      (a.dep.estimated - b.dep.estimated) || changes(a) - changes(b);
  }

  function makeLeg(trip, from, to) {
    return { route: trip.route, pattern: trip.pattern, from: from, to: to };
  }

  function makeJourney(legs) {
    return { legs: legs, dep: legs[0].from, arr: legs[legs.length - 1].to };
  }

  function findJourneys(index, from, to, afterMin, opts) {
    from = resolveStopId(index, from);
    to = resolveStopId(index, to);
    if (from === null || to === null || from === to) return [];
    opts = opts || {};
    var transferMin = opts.transferMin === undefined ? 5 : opts.transferMin;
    var limit = opts.limit === undefined ? 8 : opts.limit;
    var maxTransfers = opts.maxTransfers === undefined ? 1 : opts.maxTransfers;
    var perBoarding = opts.dedupe === 'boarding';
    var journeys = [];

    index.trips.forEach(function (tripA) {
      // Default: one best journey per trip. Boarding mode keeps one per visit.
      var best = null;
      function consider(legs, through) {
        var journey = makeJourney(legs);
        if (through) journey.through = true;
        if (best === null || compareJourneys(journey, best) < 0) best = journey;
      }

      var visitsA = tripA.visits;
      for (var i = 0; i < visitsA.length; i++) {
        var departure = visitsA[i];
        if (departure.stop !== from || displayDep(departure).min < afterMin) continue;
        for (var k = i + 1; k < visitsA.length; k++) {
          var arrival = visitsA[k];
          if (arrival.stop === to) {
            consider([makeLeg(tripA, departure, arrival)]);
            continue;
          }
          var onward = k === visitsA.length - 1 && tripA.throughTrip;
          if (onward) {
            for (var next = 1; next < onward.visits.length; next++) {
              if (onward.visits[next].stop === to) {
                consider([makeLeg(tripA, departure, arrival),
                  makeLeg(onward, onward.visits[0], onward.visits[next])], true);
              }
            }
          }
          if (maxTransfers === 0 || arrival.estimated || arrival.stop === from) continue;

          for (var b = 0; b < index.trips.length; b++) {
            var tripB = index.trips[b];
            if (tripB.tripIndex === tripA.tripIndex) continue;
            var visitsB = tripB.visits;
            for (var m = 0; m < visitsB.length; m++) {
              var transferDeparture = visitsB[m];
              if (transferDeparture.stop !== arrival.stop || transferDeparture.estimated ||
                  transferDeparture.min < arrival.min + transferMin) continue;
              for (var n = m + 1; n < visitsB.length; n++) {
                if (visitsB[n].stop !== to) continue;
                consider([
                  makeLeg(tripA, departure, arrival),
                  makeLeg(tripB, transferDeparture, visitsB[n])
                ]);
              }
            }
          }
        }
        if (perBoarding && best !== null) {
          journeys.push(best);
          best = null;
        }
      }
      if (best !== null) journeys.push(best);
    });
    journeys.sort(compareJourneys);
    return journeys.slice(0, limit);
  }

  function compareDepartures(a, b, latest) {
    var departureDiff = displayDep(a.dep).min - displayDep(b.dep).min;
    return (latest ? -departureDiff : departureDiff) || a.arr.min - b.arr.min;
  }

  function pruneJourneys(index, journeys) {
    var best = new Map();
    journeys.forEach(function (journey) {
      var finalLeg = journey.legs[journey.legs.length - 1];
      var key = index.visitTrips.get(finalLeg.to).tripIndex + ':' + journey.arr.min;
      var previous = best.get(key);
      if (!previous || displayDep(journey.dep).min > displayDep(previous.dep).min ||
          (displayDep(journey.dep).min === displayDep(previous.dep).min &&
           changes(journey) < changes(previous))) best.set(key, journey);
    });
    var candidates = Array.from(best.values());
    return candidates.filter(function (journey) {
      var departure = displayDep(journey.dep).min;
      return !candidates.some(function (other) {
        var otherDeparture = displayDep(other.dep).min;
        return otherDeparture >= departure && other.arr.min <= journey.arr.min &&
          changes(other) <= changes(journey) &&
          (otherDeparture > departure || other.arr.min < journey.arr.min ||
           changes(other) < changes(journey));
      });
    }).sort(compareJourneys);
  }

  function dayJourneys(index, from, to) {
    var journeys = findJourneys(index, from, to, 0, { limit: Infinity, dedupe: 'boarding' });
    return pruneJourneys(index, journeys).sort(function (a, b) {
      return compareDepartures(a, b, false);
    });
  }

  function lastJourneys(index, from, to) {
    var journeys = findJourneys(index, from, to, 0, { transferMin: 5, limit: Infinity, dedupe: 'boarding' });
    var directJourneys = findJourneys(index, from, to, 0, {
      transferMin: 5, limit: Infinity, maxTransfers: 0, dedupe: 'boarding'
    });
    var result = { overall: null, direct: null };
    journeys.forEach(function (journey) {
      if (result.overall === null || compareDepartures(journey, result.overall, true) < 0) result.overall = journey;
    });
    directJourneys.forEach(function (journey) {
      if (result.direct === null || compareDepartures(journey, result.direct, true) < 0) result.direct = journey;
    });
    return result;
  }

  function firstJourney(index, from, to) {
    return findJourneys(index, from, to, 0, { transferMin: 5, limit: 1 })[0] || null;
  }

  window.NamhaeBus.engine = {
    toMin: toMin,
    fmt: fmt,
    indexStopsByName: indexStopsByName,
    suggestStops: suggestStops,
    distanceKm: distanceKm,
    formatDistance: formatDistance,
    nearestStop: nearestStop,
    kakaoDirectionsUrl: kakaoDirectionsUrl,
    expandTrip: expandTrip,
    displayDep: displayDep,
    waitMinutes: waitMinutes,
    formatWait: formatWait,
    buildIndex: buildIndex,
    findJourneys: findJourneys,
    pruneJourneys: pruneJourneys,
    dayJourneys: dayJourneys,
    lastJourneys: lastJourneys,
    firstJourney: firstJourney
  };
})();
