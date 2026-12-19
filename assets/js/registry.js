// The list of tools. Strings are imported up front (they are tiny and the home
// screen needs every name); the tool code itself is loaded only when opened.

import { TOOL_IDS } from './config.js';
import { makeT } from './i18n.js';

import unitConverter from '../../tools/unit-converter/strings.js';
import worldClock from '../../tools/world-clock/strings.js';
import qrCode from '../../tools/qr-code/strings.js';
import passwordGenerator from '../../tools/password-generator/strings.js';
import textCounter from '../../tools/text-counter/strings.js';
import dateCalculator from '../../tools/date-calculator/strings.js';
import percentageCalculator from '../../tools/percentage-calculator/strings.js';
import colorConverter from '../../tools/color-converter/strings.js';
import encoder from '../../tools/encoder/strings.js';
import timer from '../../tools/timer/strings.js';

const STRINGS = {
  'unit-converter': unitConverter,
  'world-clock': worldClock,
  'qr-code': qrCode,
  'password-generator': passwordGenerator,
  'text-counter': textCounter,
  'date-calculator': dateCalculator,
  'percentage-calculator': percentageCalculator,
  'color-converter': colorConverter,
  encoder,
  timer,
};

// 24x24 stroked icons, one or more path `d` strings each.
const ICONS = {
  'unit-converter': ['M3 8.5 15.5 21 21 15.5 8.5 3z', 'm7 9.5 2-2', 'm10 12.5 1.5-1.5', 'm13 15.5 2-2', 'm16 18.5 1.5-1.5'],
  'world-clock': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.500 5.600 12 3z'],
  'qr-code': ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2.500v2.500H14z', 'M17.500 17.500H20V20h-2.500z', 'M20 14v.5', 'M14 20v-.5'],
  'password-generator': ['M14.500 4a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11z', 'M10.500 13.500 4 20', 'm6.500 17.500 2 2', 'M15.500 8.500h.01'],
  'text-counter': ['M4 6h16', 'M4 11h16', 'M4 16h9', 'M17 15v5', 'M14.500 17.500h5'],
  'date-calculator': ['M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', 'M4 10h16', 'M8 3v4', 'M16 3v4', 'M8 15h3', 'M14 15h2'],
  'percentage-calculator': ['M19 5 5 19', 'M7.500 5a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z', 'M16.500 14a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z'],
  'color-converter': ['M12 3.500S6 10 6 14.500a6 6 0 0 0 12 0C18 10 12 3.500 12 3.500z', 'M9 15a3 3 0 0 0 3 3'],
  encoder: ['m8 7-5 5 5 5', 'm16 7 5 5-5 5', 'm13.500 5-3 14'],
  timer: ['M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M12 11v3.500', 'M9.500 3h5', 'M12 3v4', 'm18.500 7.500 1.500-1.500'],
};

export const tools = TOOL_IDS.map((id) => ({
  id,
  icon: ICONS[id],
  strings: STRINGS[id],
  t: makeT(STRINGS[id]),
  load: () => import(`../../tools/${id}/tool.js`),
}));

const byId = new Map(tools.map((tool) => [tool.id, tool]));

export function getTool(id) {
  return byId.get(id) || null;
}
