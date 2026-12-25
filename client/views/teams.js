import { byId, element, flaggedName, teamLogo } from '../ui.js';
import { teamKey } from '../../shared/teams.js';

const teamGrid = byId('teams');
const roster = byId('roster');
const back = byId('all-teams');

function showRoster(team) {
  teamGrid.hidden = true;
  roster.hidden = false;
  const title = byId('team-name');
  title.replaceChildren();
  const logo = teamLogo(team.label);
  if (logo) title.append(logo);
  if (team.url) {
    const link = element('a', team.label + ' ↗');
    link.href = team.url;
    title.append(link);
  } else {
    title.append(team.label);
  }

  // Older event guides have a single roster string.
  const [names, coach] = (team.text ?? '').split(/(?: · )?Coach: /);
  const players = team.players?.length ? team.players : (names || 'TBA').split(', ').map(name => ({ name }));
  const lineup = byId('lineup');
  lineup.replaceChildren();
  function appendGroup(role, people) {
    const group = document.createElement('div');
    group.append(element('dt', role));
    for (const person of people) {
      const value = document.createElement('dd');
      value.append(flaggedName(person.name, person.country, person.code));
      group.append(value);
    }
    lineup.append(group);
  }
  appendGroup('Players', players);
  appendGroup('Coach', [team.coach ?? { name: coach || '—' }]);
}

export function renderTeams(teams, selectedTeam, onSelect) {
  back.onclick = () => {
    const button = Array.from(teamGrid.children).find(item => item.value === selectedTeam);
    selectedTeam = undefined;
    roster.hidden = true;
    teamGrid.hidden = false;
    onSelect(undefined);
    (button?.hasAttribute('data-omitted') ? byId('expand') : button)?.focus();
  };

  const rosters = new Map();
  const fragment = document.createDocumentFragment();
  for (const team of teams) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = team.label;
    button.setAttribute('aria-label', team.label + ' roster');
    const logo = teamLogo(team.label);
    if (logo) button.append(logo);
    button.append(element('span', team.label));
    function open() {
      selectedTeam = team.label;
      showRoster(team);
      onSelect(selectedTeam);
      back.focus();
    }
    button.addEventListener('click', open);
    const key = teamKey(team.label);
    rosters.set(key, rosters.has(key) ? null : open);
    fragment.append(button);
  }
  teamGrid.replaceChildren(fragment);
  byId('teams-empty').hidden = teams.length > 0;
  const active = teams.find(team => team.label === selectedTeam);
  if (active) showRoster(active);
  else {
    if (selectedTeam) onSelect(undefined);
    teamGrid.hidden = false;
    roster.hidden = true;
  }
  return rosters;
}
