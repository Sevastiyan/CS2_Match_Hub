import { teamKey } from '../shared/teams.js';

export const byId = id => document.getElementById(id);

const logos = new Set(TEAM_LOGOS);
const flags = new Set(COUNTRY_FLAGS);

export function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function teamLogo(name) {
  const file = teamKey(name) + '.png';
  if (logos.has(file)) {
    const image = new Image();
    image.alt = '';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = './logos/' + file;
    return image;
  }
}

export function updateLink(id, url) {
  const link = byId(id);
  link.hidden = !url;
  if (url) link.href = url;
  else link.removeAttribute('href');
}

export function flaggedName(name, country, code) {
  const member = element('span', '', 'member');
  if (flags.has(code + '.png')) {
    const flag = new Image();
    flag.src = './flags/' + code + '.png';
    flag.alt = country;
    flag.title = country;
    member.append(flag);
  }
  member.append(element('span', name));
  return member;
}
