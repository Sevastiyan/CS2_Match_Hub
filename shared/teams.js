// Use the same team identity for logos, provider fixtures and Reddit discussions.
const aliases = new Map(Object.entries({
  navi: 'natusvincere', g2: 'g2esports', fut: 'futesports', spirit: 'teamspirit',
  liquid: 'teamliquid', vitality: 'teamvitality', falcons: 'teamfalcons', faze: 'fazeclan',
  nip: 'ninjasinpyjamas', mongolz: 'themongolz', aurora: 'auroragaming',
  '9z': '9zteam', imperial: 'imperialesports', lvg: 'lynnvisiongaming',
  parivision: 'pvision', betboom: 'bbteam', betboomteam: 'bbteam', '100t': '100thieves',
  bb: 'bbteam', nemiga: 'nemigagaming', dendele: 'dendelecs',
  bbl: 'bblesports', luminosity: 'luminositygaming', gl: 'gamerlegion',
  apogee: 'betclicapogeeesports', apogeeesports: 'betclicapogeeesports',
}));

export function teamKey(name) {
  const key = name.normalize('NFKD').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]/g, '');
  return aliases.get(key) ?? (key || name.trim().toLowerCase());
}
