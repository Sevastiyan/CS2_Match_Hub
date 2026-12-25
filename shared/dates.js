export function matchdayDate(time, timeZone = 'UTC') {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(time);
  const part = type => parts.find(entry => entry.type === type).value;
  return [part('year'), part('month'), part('day')].join('-');
}

export function fixtureDay(match, timeZone) {
  const start = Date.parse(match.startsAt);
  return Number.isFinite(start) ? matchdayDate(start, timeZone) : match.matchday;
}

export function tournamentDays({ startDate, endDate, timeZone, matches, matchday }, now = Date.now()) {
  const groups = new Map();
  if (matchday) groups.set(matchday, matches);
  else {
    const end = Date.parse(endDate);
    for (let day = Date.parse(startDate); day <= end; day += 86400000) {
      groups.set(new Date(day).toISOString().slice(0, 10), []);
    }
    for (const match of matches) {
      const key = fixtureDay(match, timeZone) ?? 'TBA';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(match);
    }
  }
  const dates = [...groups.keys()].sort();
  const today = matchdayDate(now, timeZone);
  const dated = dates.filter(day => day !== 'TBA');
  const initial = dated.find(day => day >= today) ?? dated.findLast(day => groups.get(day).length)
    ?? dated.at(-1) ?? dates[0];
  return { dates, groups, today, initial };
}

export function matchesOnDay(matches, date, timeZone) {
  return matches.filter(match => fixtureDay(match, timeZone) === date);
}

export function matchdayTitle(event, date) {
  const label = new Intl.DateTimeFormat('en', {
    timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric',
  }).format(new Date(date + 'T00:00:00Z'));
  return event.title + ' | Daily Match Discussion | ' + label;
}
