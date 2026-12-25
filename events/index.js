// Keep the original boards available to installations that predate Redis imports.
import bucharest from './examples/pgl-bucharest-2027.json' with { type: 'json' };
import masters from './examples/pgl-masters-bucharest-2026.json' with { type: 'json' };

export const events = [bucharest, masters];
