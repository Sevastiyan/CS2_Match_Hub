import { byId, element, flaggedName, updateLink } from '../ui.js';

// Keep unfamiliar format rules intact when displaying imported stage descriptions.
function stageNotes(text = '') {
  return text
    .replace(/^(\d+) (?:Team Swiss System Format|teams · Swiss)(?= · |$)/i, '$1-team Swiss')
    .replace('Single-Elimination bracket', 'Single elimination')
    .replace('All matches (excl. Grand Final) are Bo3 · Grand Final is Bo5', 'Best of 3 · Best of 5 final')
    .replace('All matches are Bo3', 'Best of 3')
    .replace(/Top (\d+) teams proceed to Playoffs/, 'Top $1 advance')
    .split(' · ');
}

function renderDetails(container, items) {
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const row = document.createElement('div');
    const term = element('dt', item.label);
    const value = element('dd', item.text);
    if (item.members) {
      value.replaceChildren(...item.members.map(person => flaggedName(person.name, person.country, person.code)));
    }
    if (item.code) value.replaceChildren(flaggedName(item.text, item.country, item.code));
    if (container.id === 'format') {
      value.replaceChildren(...stageNotes(item.text).map(note => element('span', note)));
    }
    if (item.url) {
      const link = element('a', item.text + ' ↗');
      link.href = item.url;
      value.replaceChildren(link);
    }
    row.append(term, value);
    fragment.append(row);
  }
  container.replaceChildren(fragment);
}

export function renderOverview(data) {
  updateLink('liquipedia-source', data.source);
  updateLink('hltv-source', data.hltv);
  const groups = data.guide ?? [];
  const itemsFor = title => groups.find(group => group.title === title)?.items ?? [];
  const items = itemsFor('Event details').map(item =>
    item.label === 'Team slots' ? { ...item, label: 'Teams' } : item);
  if (data.location) items.push({
    label: 'Location', text: data.location, country: data.country, code: data.countryCode,
  });
  if (data.dates || (data.startDate && data.endDate)) {
    const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const range = data.startDate && data.endDate
      ? dates.formatRange(new Date(data.startDate), new Date(data.endDate)) : data.dates;
    items.push({ label: 'Dates', text: range });
  }
  const order = ['Location', 'Dates', 'Venue', 'Organizer', 'Teams', 'Prize pool'];
  items.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  const format = itemsFor('Format');
  const talent = itemsFor('Broadcast').filter(item =>
    item.members?.length || (!item.url && item.text && !/^TBA\b/i.test(item.text)));
  byId('event-label').hidden = !items.length;
  renderDetails(byId('overview'), items);
  byId('format-label').hidden = !format.length;
  renderDetails(byId('format'), format);
  byId('talent-label').hidden = !talent.length;
  renderDetails(byId('talent'), talent);
}
