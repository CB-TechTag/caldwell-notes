// Caldwell Notes — on-device heuristic service-note extractor + formatter.
// Pure JS (no DOM), shared by the app and the Node unit tests.

export const OFFICE_NAMES = ['carson', 'trish', 'trisha'];
const SELF_LABELS = ['carson', 'tech', 'me'];
const GENERIC_LABELS = ['caller', 'speaker', 'customer', 'voicemail', 'unknown', 'speaker 1', 'speaker 2', 'person'];

const BIZ_WORDS = ['bakery', 'restaurant', 'market', 'mercado', 'equipment', 'cafe', 'café', 'grill', 'deli', 'hotel', 'inn', 'motel',
  'school', 'church', 'store', 'foods', 'food', 'company', 'co', 'inc', 'llc', 'services', 'service', 'appliance', 'appliances',
  'kitchen', 'bar', 'pizza', 'pizzeria', 'burger', 'burgers', 'taqueria', 'panaderia', 'carniceria', 'brewery', 'brewing', 'winery',
  'diner', 'bistro', 'catering', 'liquor', 'liquors', 'mart', 'grocery', 'supermarket', 'farms', 'farm', 'dairy', 'creamery',
  'hospital', 'clinic', 'center', 'centre', 'club', 'lodge', 'resort', 'casino', 'station', 'shop', 'tavern', 'pub', 'steakhouse',
  'sushi', 'thai', 'chinese', 'mexican', 'kitchens', 'refrigeration', 'mechanical', 'hvac', 'distributing', 'distribution',
  'produce', 'packing', 'cold storage', 'warehouse', 'costco', 'safeway', 'walmart', 'target', 'starbucks', "mcdonald's", 'subway',
  'nob hill', "raley's", 'whole foods', 'sprouts', "wendy's", 'chevron', 'arco', 'house', 'railroad', 'railway', 'chart house', 'grille', 'buffet', 'cantina', 'saloon', 'ranch', 'vineyards', 'arena', 'casino'];

const CITIES = ['Hollister', 'Salinas', 'San Jose', 'Santa Cruz', 'Gilroy', 'Monterey', 'Watsonville', 'Morgan Hill', 'San Juan Bautista',
  'Seaside', 'Marina', 'Castroville', 'Prunedale', 'Aptos', 'Capitola', 'Scotts Valley', 'Los Gatos', 'Campbell', 'Santa Clara',
  'Sunnyvale', 'Milpitas', 'Fremont', 'Carmel', 'Pacific Grove', 'King City', 'Soledad', 'Gonzales', 'Greenfield', 'Los Banos',
  'Merced', 'Fresno', 'Modesto', 'San Francisco', 'Oakland', 'Tres Pinos', 'Freedom', 'Felton', 'Ben Lomond', 'Boulder Creek',
  'Cupertino', 'Mountain View', 'Palo Alto', 'Saratoga', 'San Martin', 'Chualar', 'Pajaro', 'Moss Landing', 'Big Sur', 'Turlock',
  'Stockton', 'Tracy', 'Livermore', 'Pleasanton', 'Hayward', 'Newark', 'Union City'];

const EQUIPMENT = ['walk-in cooler', 'walk-in freezer', 'walk in cooler', 'walk in freezer', 'walk-in', 'walk in', 'reach-in', 'reach in',
  'ice machine', 'ice maker', 'icemaker', 'soda fountain', 'soda machine', 'beverage cooler', 'display case', 'deli case', 'prep table',
  'sandwich unit', 'pizza table', 'cooler', 'freezer', 'refrigerator', 'fridge', 'compressor', 'condenser', 'condensing unit',
  'evaporator', 'evap', 'fan motor', 'thermostat', 'expansion valve', 'txv', 'solenoid', 'defrost', 'drain line', 'dish machine', 'dishmachine', 'dish washer', 'pump', 'bearings', 'bearing',
  'grease reservoir', 'grease trap', 'fryer', 'hood', 'exhaust fan', 'make-up air', 'oven', 'combi', 'steamer', 'dishwasher',
  'air conditioner', 'air conditioning', 'a/c', 'ac unit', 'hvac', 'heat pump', 'furnace', 'heater', 'boiler', 'rooftop unit', 'rtu',
  'mini split', 'mini-split', 'chiller', 'cooling tower', 'glycol', 'keg cooler', 'kegerator', 'blast chiller', 'water filter',
  'refrigerant', 'freon', 'coil', 'coils', 'door gasket', 'gasket', 'door heater', 'ice bin', 'merchandiser'];

const PROBLEMS = ['not cooling', "isn't cooling", "won't cool", 'not cold', 'too warm', 'warm', 'not freezing', 'iced up', 'icing up',
  'ice buildup', 'frozen', 'leaking', 'leak', 'not working', "isn't working", "doesn't work", 'down', 'on the fritz', 'broken',
  'broke', 'stopped', 'not running', "won't start", 'tripping', 'tripped', 'breaker', 'alarm', 'noise', 'noisy', 'loud', 'rattling',
  'grinding', 'buzzing', 'short cycling', 'running constantly', 'water on the floor', 'dripping', 'temperature', 'degrees',
  'problem', 'an issue', 'the issue', 'machine issue', 'issues', 'trouble', 'defective', 'failed', 'acting up', 'again', 'no ice', 'not making ice', 'blowing hot',
  'hot air', 'smell', 'smoke', 'sparking', 'error code'];

const SYMPTOMS = ['running hard', 'running really hard', 'hitting', 'hits', 'banging', 'knocking', 'squealing', 'squeaking', 'frozen up', 'froze up',
  'iced up', 'icing', 'feels like warm', 'feel like warm', 'feels warm', 'getting warm', 'warm', 'not cooling', 'not holding', 'won\'t hold', 'leaking', 'leak',
  'down last night', 'went down', 'going down', 'is down', 'are down', 'was down', 'were down', 'down', 'tripping', 'tripped', 'won\'t start', 'not working',
  'not running', 'noise', 'noisy', 'loud', 'rattling', 'grinding', 'buzzing', 'smell', 'smoke', 'on the fritz', 'acting up'];
const SYMPTOM_RX = /\b(?:running (?:really |very )?hard|hitting|banging|knocking|squeal\w*|frozen up|froze up|iced up|icing up|(?:feels?|feels like|getting)(?:,? like)? warm|warm|not cooling|not holding|leaking|down last night|went down|is down|are down|was down|were down|tripping|tripped|won'?t start|not working|noisy|rattling|grinding|on the fritz)\b/i;
const CARSON_RX = /\b(?:i'?m headed|i am headed|i'?ve got to go|i have to go|i gotta go|i'?ll get to|i will get to|i can make it|i'?ll be there|i will be there|what time|is this something|would you like (?:me|to have me)|do you want me|i'?ve got one call|one call ahead|best i can do|driving the opposite|i can do that|i can make it up|when i get done|i'?ll give you a call|let you know i'?m headed|headed that way)\b/i;
const OTHER_JOB_RX = /\b(?:different call|another call|other call|call ahead|ahead of you|opposite way|pebble beach)\b/i;

const SERVICE_VERBS = ['repair', 'repaired', 'fix', 'fixed', 'replace', 'replaced', 'install', 'installed', 'installation', 'service call', 'needs service',
  'serviced', 'maintenance', 'look at', 'check it out', 'quote', 'estimate', 'schedule', 'p.o.', 'po', 'purchase order',
  'rooms', 'start-up', 'startup', 'cleaning', 'part', 'parts', 'warranty'];

const TIMING_RX = new RegExp('\\b(' + [
  'today', 'tonight', 'tomorrow', 'this morning', 'this afternoon', 'this evening', 'in the morning', 'in the afternoon',
  'next week', 'this week', 'this weekend', 'by the weekend', 'the next day', 'next day', 'asap', 'as soon as possible',
  'right away', 'emergency', 'urgent', 'urgently', 'immediately', 'first thing', 'end of (?:the )?day',
  '(?:this |next |on |by )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?',
  "\\d{1,2}(?::\\d{2})?\\s*(?:o'?clock|a\\.?m\\b\\.?|p\\.?m\\b\\.?)", "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)(?:\\s+(?:thirty|fifteen|forty-five))?\\s*(?:o'?clock|a\\.?m\\b\\.?|p\\.?m\\b\\.?)", "(?:at|by|around|after|before)\\s+\\d{1,2}(?::\\d{2})?(?![\\d-])",
  '(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)(?:\\s+of\\s+[a-z]+)?',
  '(?:january|february|march|april|may|june|july|august|september|october|november|december)\\s+\\d{1,2}(?:st|nd|rd|th)?',
  "don't want to wait", "can't wait"
].join('|') + ')(?![a-z])', 'i');

const URGENT_RX = /\b(emergency|urgent|urgently|asap|as soon as possible|right away|immediately|don't want to wait|can't wait|losing product|everything is melting)\b/i;
const CALLBACK_RX = /\b(call (?:me|us|him|her) back|call back|callback|give (?:me|us) a (?:call|ring)|have (?:somebody|someone) (?:give (?:me|us) a call|call)|reach me|text me|let me know|call me (?:in|at|on|tomorrow)|somebody call me|someone call me|leave a note)\b/i;
const RETURN_RX = /\b(call tag|bubble wrap|ship(?:ping)? (?:it|them)? ?back|bring (?:it )?back|return (?:it|the)|send (?:it )?back|rma)\b/i;
const TICKET_RX = /\b(ticket|work order|authorization|po number|p\.o\. number|purchase order)\b/i;
const UNCLEAR_RX = /\[(?:unclear|inaudible|unintelligible)[^\]]*\]|\((?:unclear|inaudible|unintelligible)[^)]*\)/gi;

const STOP_NAMES = new Set(['hi', 'hello', 'hey', 'yes', 'yeah', 'no', 'okay', 'ok', 'all', 'right', 'good', 'well', 'so', 'thanks', 'thank',
  'the', 'a', 'an', 'this', 'that', 'it', 'i', 'we', 'you', 'they', 'he', 'she', 'just', 'calling', 'sir', 'man', 'buddy', 'boss',
  'bye', 'uh', 'um', 'oh', 'please', 'sorry', 'again', 'there', 'here', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday',
  'saturday', 'sunday', 'today', 'tomorrow', 'morning', 'afternoon', 'evening', 'mr', 'mrs', 'ms', 'not', 'being', 'going', 'from',
  'with', 'regarding', 'about', 'your', 'our', 'my', 'listen', 'look', 'sure', 'great', 'perfect', 'awesome', 'cool',
  'hold', 'one', 'second', 'actually', 'mister', 'god', 'friend', 'guys', 'folks', 'everyone', 'everybody', 'speaking', 'me', 'us',
  'him', 'her', 'them', 'back', 'if', 'when', 'what', 'how', 'is', 'was', 'in', 'on', 'at', 'for', 'to', 'and', 'but', 'or',
  'yep', 'nope', 'alright', 'sounds', 'appreciate', 'otherwise', 'also', 'maybe', 'perhaps', 'p', 'po']);

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NUM_WORDS = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };

function escRx(s) { return s.replace(/[.*+?^$\{}()|[\]\\\/]/g, '\\$&'); }
function hasAny(text, list) {
  const t = text.toLowerCase();
  return list.filter((w) => new RegExp('(^|[^a-z0-9])' + escRx(w) + '($|[^a-z0-9])', 'i').test(t));
}
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function fmtDate(d) { return DAY_ABBR[d.getDay()] + ' ' + MON_ABBR[d.getMonth()] + ' ' + d.getDate(); }
function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }

export function normalizeSpokenDigits(text) {
  return text.replace(/\b(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[\s,-]+){6,}(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (m) => m.split(/[\s,-]+/).filter(Boolean).map((w) => NUM_WORDS[w.toLowerCase()] ?? '').join(''));
}

/** Collapse Whisper "hallucination loops" (the same short phrase repeated over and over). */
export function collapseRepeats(text) {
  let t = String(text || '').replace(/\s*>>\s*/g, '\n').trim(); // Whisper marks speaker turns with >>
  let removed = false;
  for (let n = 1; n <= 8; n++) {
    const rx = new RegExp('((?:\\S+\\s+){' + (n - 1) + '}\\S+?)([\\s,.!?]+\\1){3,}', 'gi');
    t = t.replace(rx, (_m, phrase) => { removed = true; return phrase; });
  }
  t = t.replace(/[ \t]{2,}/g, ' ').trim();
  return removed ? t + ' [repeated phrase collapsed: audio may be unclear here]' : t;
}

/** Whisper's small model marks speaker turns with " - " dashes; turn them into readable line breaks. */
export function cleanSpeakerDashes(text) {
  let t = String(text || '');
  const marks = (t.match(/(?:^|[.!?]\s+)-\s+(?=[A-Z0-9"'])/g) || []).length;
  if (marks < 2 && !/^\s*-\s+/.test(t)) return t; // a lone dash is probably punctuation, not a turn marker
  t = t.replace(/(^|[.!?]\s+)-\s+(?=[A-Z0-9"'])/g, (_m, pre) => (pre ? pre.trimEnd() + '\n' : ''));
  return t.replace(/^\s*-\s+/, '').trim();
}


/** Conservative fixes for mishearings seen on Carson's calls. Never changes digits. */
export function applyDomainCorrections(text) {
  let t = String(text || '');
  t = t.replace(/\b(?:char|chart|charge|chard)[\s-]?house\b/gi, 'Chart House');
  t = t.replace(/\b(?:disk|disc)[\s-]?machine/gi, (m) => (m[0] === 'D' ? 'Dish machine' : 'dish machine'));
  t = t.replace(/\byou got a bus\b/gi, 'you got it, boss');
  if (/\bJuan\b/.test(t)) t = t.replace(/\b(thank you|thanks),?\s+one\b(?=\s*(?:[,.!?]|$))/gi, (_m, a) => a + ', Juan');
  return t;
}

/** Split run-on sentences where a turn starts with Okay/Yeah/All right but Whisper left out the punctuation. */
function splitRunOns(sentences) {
  const out = [];
  for (const s of sentences) {
    const pieces = s.text.split(/(?<=[a-z0-9])\s+(?=(?:Okay|Ok|All right|Alright|Yeah)[,.!?\s])/);
    for (const p of pieces) if (p.trim()) out.push({ ...s, text: p.trim() });
  }
  return out;
}

export function parseTranscript(raw) {
  const text = applyDomainCorrections(cleanSpeakerDashes(String(raw || '').replace(/\r/g, '').replace(/<\/?details>|<\/?summary>/g, '').trim()));
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const sentences = [];
  const speakers = [];
  for (const line of lines) {
    let speaker = null;
    let body = line;
    const m = line.match(/^\[?([A-Z][A-Za-z.'-]*(?: [A-Z0-9][A-Za-z.'-]*)?)\]?\s*:\s+(.*)$/);
    if (m && !/^(Note|Notes|Issue|Timing|Business|Number)$/i.test(m[1])) {
      speaker = m[1];
      body = m[2];
      if (!speakers.includes(speaker)) speakers.push(speaker);
    }
    const parts = body.split(/(?<=[.!?])\s+(?=[A-Z0-9"'\[(¿¡])/);
    for (const p of parts) {
      const s = p.trim();
      if (s) sentences.push({ speaker, text: s, self: speaker ? SELF_LABELS.includes(speaker.toLowerCase()) : false });
    }
  }
  return { text, sentences, speakers };
}

export function extractPhones(raw) {
  const text = normalizeSpokenDigits(raw);
  const rx = /(?<![\d-])(?:\+?(1)[\s.-]*)?\(?(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})(?!\d)(?:,?\s*(?:at\s+)?(?:extension|ext\.?|x)\s*(\d{1,6}))?/gi;
  const out = [];
  const seen = new Map();
  let m;
  while ((m = rx.exec(text))) {
    const area = m[2];
    if (/^[01]/.test(area)) continue;
    const base = (m[1] ? '1-' : '') + area + '-' + m[3] + '-' + m[4];
    const key = area + m[3] + m[4];
    const before = text.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
    const label = /\b(cell|mobile)\b/.test(before) ? 'cell' : /\b(office|shop|store|restaurant|main line)\b/.test(before) ? 'office' : '';
    const ext = m[5] || '';
    if (seen.has(key)) {
      const e = seen.get(key);
      if (!e.ext && ext) e.ext = ext;
      if (!e.label && label) e.label = label;
      continue;
    }
    const entry = { number: base, digits: key, ext, label, index: m.index };
    seen.set(key, entry);
    out.push(entry);
  }
  return out;
}

const DIGIT_WORD = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
/** Spoken digit words -> digits, but only inside a phone-number dictation (after a "phone number"/"call back" prompt). */
function digitsFromWords(text) {
  const promptRx = /\b(?:phone number|number for you|good number|call (?:me|you|us) back|callback|reach (?:me|you)|your number|my number|cell)\b/gi;
  let m; const spans = [];
  while ((m = promptRx.exec(text))) spans.push([m.index, m.index + 220]);
  if (!spans.length) return text;
  return text.replace(/\b(?:(?:zero|oh|o|one|two|three|four|five|six|seven|eight|nine)[\s,.-]+){2,}(?:zero|oh|o|one|two|three|four|five|six|seven|eight|nine)\b/gi, (mm, off) =>
    spans.some(([a, b]) => off >= a && off <= b) ? mm.split(/[\s,.-]+/).filter(Boolean).map((w) => DIGIT_WORD[w.toLowerCase()]).join('') : mm);
}
const PHONE_FILLER = "(?:[\\s,.;:?-]|\\b(?:uh[- ]?huh|uhuh|mm[- ]?hmm|mhm|uh+|um+|hmm+|okay|ok|yeah|yes|yep|right|sure|alright|all right|got it|let'?s see|and)\\b)+";
const PHONE_PROMPT_RX = /\b(?:phone number|number for you|good number|what(?:'s| is) (?:a|the|your) (?:good )?number|call (?:me|you|us) back|callback|reach (?:me|you)|your number|my number|best number|cell)\b/i;
/**
 * Phone numbers dictated in pieces with acknowledgements in between (area code, then prefix, then last four, with "uh-huh" between).
 * Joins 3-3-4 digit groups separated only by fillers/punctuation. Never adds, drops or changes digits.
 */
export function extractSplitPhones(raw) {
  const text = digitsFromWords(normalizeSpokenDigits(String(raw || '')));
  const rx = new RegExp('(?<![\\d-])(\\d{3})(' + PHONE_FILLER + ')(\\d{3})(' + PHONE_FILLER + ')(\\d{4})(?!\\d)', 'gi');
  const found = [];
  let m;
  while ((m = rx.exec(text))) {
    const fillerish = (g) => /[a-z]/i.test(g);
    const before = text.slice(Math.max(0, m.index - 120), m.index);
    if (!fillerish(m[2]) && !fillerish(m[4]) && !PHONE_PROMPT_RX.test(before)) continue; // plain "area. prefix. line" groups need a prompt nearby
    if (/^[01]/.test(m[1])) continue;
    found.push({ number: m[1] + '-' + m[3] + '-' + m[5], digits: m[1] + m[3] + m[5], ext: '', label: '', index: m.index, split: true });
  }
  // Prompt followed by digit groups that don't add up to 10 digits: flag, never guess.
  const partial = [];
  if (!found.length) {
    const pr = new RegExp(PHONE_PROMPT_RX.source, 'gi');
    while ((m = pr.exec(text))) {
      const win = text.slice(m.index + m[0].length, m.index + m[0].length + 120);
      const groups = win.match(/\d+/g) || [];
      const digits = groups.join('');
      if (groups.length >= 2 && digits.length >= 6 && digits.length !== 10 && !(digits.length === 11 && digits[0] === '1')) { partial.push({ heard: groups.join(' '), digits }); break; }
    }
  }
  return { found, partial, text };
}

/** Digit runs that sound like a callback number but aren't a full 10-digit number (Whisper dropped/added a digit). */
export function extractPartialPhones(raw, full = []) {
  const text = normalizeSpokenDigits(raw);
  const rx = /(?<![\d-])\d[\d.-]{5,15}\d(?![\d-])/g;
  const out = [];
  let m;
  while ((m = rx.exec(text))) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length < 7 || digits.length === 10 || (digits.length === 11 && digits[0] === '1') || digits.length > 12) continue;
    if (full.some((p) => p.digits.includes(digits) || digits.includes(p.digits))) continue;
    const before = text.slice(Math.max(0, m.index - 50), m.index).toLowerCase();
    if (!/\b(call|number|cell|phone|reach|text|line|at)\b/.test(before)) continue;
    if (!out.some((o) => o.digits === digits)) out.push({ heard: m[0], digits });
  }
  return out;
}
export function formatPhone(p) {
  if (!p) return '';
  let s = p.number + (p.ext ? ', ext. ' + p.ext : '');
  if (p.label) s += ' (' + p.label + ')';
  return s;
}
export function normalizeProvidedPhone(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  const found = extractPhones(s);
  if (found.length) return { ...found[0], provided: true };
  return { number: s, digits: s.replace(/\D/g, ''), ext: '', label: '', provided: true };
}

const NAME_TOKEN = "[A-Z][a-zA-Z'’-]+";
function isName(w) {
  if (w && /^[A-Z0-9]{2,3}$/.test(w)) return false; // abbreviations like OT, PO, AC
  return !!w && /^[A-Z][a-zA-Z'’-]+$/.test(w) && !STOP_NAMES.has(w.toLowerCase()) && !BIZ_WORDS.includes(w.toLowerCase()) && !CITIES.includes(w);
}
const BIZ_CAPTURE = "((?:[A-Z0-9][\\w'’&.-]*)(?:,?\\s+(?:[A-Z0-9][\\w'’&.-]*|&|and|of|the|de|del|la|los|las|el))*)";

function looksBusiness(phrase) {
  const words = phrase.toLowerCase().split(/[\s,]+/);
  return words.some((w) => BIZ_WORDS.includes(w.replace(/[.,]$/, ''))) || hasAny(phrase, BIZ_WORDS.filter((b) => b.includes(' '))).length > 0;
}
function trimBiz(s) {
  return s.replace(/(?:,?\s+(?:and|of|the|de|del|la|los|las|el|&|in))+$/i, '').replace(/[.,;:]+$/, '').trim();
}
function splitCity(s) {
  for (const c of CITIES) {
    const rx = new RegExp('^(.*?)(?:,?\\s+(?:in|of)\\s+|,\\s*|\\s+)' + escRx(c) + '$');
    const m = s.match(rx);
    if (m && m[1].trim()) return { name: trimBiz(m[1]), city: c };
  }
  return { name: s, city: '' };
}
function bizWithCity(name, after) {
  let city = '';
  const tail = after.match(new RegExp('^\\s*(?:,\\s*|\\s+(?:in|of|over in|out in)\\s+)(' + CITIES.map(escRx).join('|') + ')\\b'));
  if (tail) city = tail[1];
  const sp = splitCity(name);
  if (sp.city) { name = sp.name; city = city || sp.city; }
  return city ? name + ', ' + city : name;
}

export function extractPeopleAndBusiness(parsed) {
  const { sentences, speakers } = parsed;
  let business = '';
  let primary = '';
  const mentions = [];
  const callerSents = sentences.filter((s) => !s.self);
  const labeled = speakers.filter((s) => !SELF_LABELS.includes(s.toLowerCase()) && !GENERIC_LABELS.includes(s.toLowerCase()) && isName(s.split(' ')[0]));

  const tryBiz = (cand, after) => {
    if (business || !cand) return;
    const c = trimBiz(cand);
    if (!c || STOP_NAMES.has(c.toLowerCase()) || /^(Carson|Commercial Service)/i.test(c)) return;
    business = bizWithCity(c, after || '');
  };

  for (const s of callerSents) {
    const t = s.text;
    let m;
    if (!primary && (m = t.match(new RegExp("\\b(?:my name is|my name's|this is|it's|it is|i am|i'm)\\s+(" + NAME_TOKEN + ")(?:\\s+(" + NAME_TOKEN + "))?\\s*,?\\s*(?:from|with|at|over at|calling from|here at|of)\\s+(?:the\\s+)?" + BIZ_CAPTURE, 'i')))) {
      if (isName(m[1])) {
        const last = m[2] && isName(m[2]) && !looksBusiness(m[2]) ? ' ' + m[2] : '';
        primary = m[1] + last;
        tryBiz(m[3], t.slice(m.index + m[0].length));
      }
    }
    if (!primary && (m = t.match(new RegExp("\\b(?:my name is|my name's)\\s+(" + NAME_TOKEN + ")(?:\\s+(" + NAME_TOKEN + "))?", 'i')))) {
      if (isName(m[1])) primary = m[1] + (m[2] && isName(m[2]) ? ' ' + m[2] : '');
    }
    if ((m = t.match(new RegExp("\\b(?:calling from|calling on behalf of|i'm with|i am with|we're with|we are with)\\s+(?:the\\s+)?" + BIZ_CAPTURE)))) {
      tryBiz(m[1], t.slice(m.index + m[0].length));
    }
    if (!business && (m = t.match(new RegExp("\\b(?:[Tt]his is|[Ii]t's|[Yy]ou've reached|[Yy]ou have reached)\\s+(?:the\\s+)?" + BIZ_CAPTURE)))) {
      const cand = trimBiz(m[1]);
      const words = cand.split(/[\s,]+/);
      if (looksBusiness(cand) || (words.length >= 2 && !isName(words[0]))) tryBiz(cand, t.slice(m.index + m[0].length));
      else if (!primary && isName(words[0]) && words.length <= 2) primary = words.filter(isName).join(' ');
    }
    if (!primary && (m = t.match(new RegExp("^(?:hi|hey|hello|yeah|yes)?[, ]*(" + NAME_TOKEN + ")\\s+here\\b", 'i')))) {
      if (isName(cap(m[1]))) primary = cap(m[1]);
    }
  }
  if (!primary && labeled.length) primary = labeled[0];
  if (!primary) {
    for (const s of sentences) {
      const m = s.text.match(new RegExp("^(?:all right|alright|hey|hi|hello|okay|ok|so|yeah|thanks|thank you|good morning|good afternoon|good evening)[, ]+(" + NAME_TOKEN + ")\\s*[,.!?]", 'i'));
      if (m && isName(m[1]) && !OFFICE_NAMES.includes(m[1].toLowerCase())) { primary = m[1]; break; }
    }
  }
  if (primary && primary.toLowerCase().split(/\s+/).every((w) => OFFICE_NAMES.includes(w))) primary = '';

  // Names Carson says when greeting or signing off ("Alright, <name>", "You bet, <name>", "See you tomorrow, <name>").
  if (!primary) {
    const addrRx = new RegExp("\\b(?:you betcha|you bet|thanks|thank you|good morning|good afternoon|good evening|see you(?: tomorrow| later| then)?|see ya|bye(?:[- ]bye)?|goodbye|take care|appreciate it|all right|alright|hey|hi|hello|okay|ok|sounds good)[,!]?\\s+(" + NAME_TOKEN + ")(?=\\s*[,.!?]|\\s*$)", 'gi');
    for (const s of sentences) {
      let m;
      addrRx.lastIndex = 0;
      while ((m = addrRx.exec(s.text))) {
        const n = cap(m[1].toLowerCase());
        if (!isName(n) || OFFICE_NAMES.includes(n.toLowerCase()) || STOP_NAMES.has(n.toLowerCase())) continue;
        if (CITIES.some((c) => c.startsWith(n)) || looksBusiness(n)) continue;
        primary = n;
        break;
      }
      if (primary) break;
    }
  }


  // Business named as the place to go ("I'll get to the <business>", "headed over to <business>", "over at X").
  if (!business) {
    const goRx = new RegExp("\\b(?:get to|getting to|go to|going to|headed (?:to|over to|out to)|heading (?:to|over to|out to)|make it (?:to|up to|out to)|stop by|swing by|over at|out at|down at)\\s+(?:the[\\s,]+)?(?:(?:uh|um)[\\s,]+)?" + BIZ_CAPTURE, 'g');
    for (const s of sentences) {
      let m;
      goRx.lastIndex = 0;
      while ((m = goRx.exec(s.text))) {
        const cand = trimBiz(m[1]);
        const words = cand.split(/\s+/);
        if (!cand || /^(?:Pebble Beach|Commercial)/i.test(cand) || CITIES.includes(cand)) continue;
        if (!looksBusiness(cand)) continue;
        if (words.every((w) => !/^[A-Z]/.test(w))) continue;
        tryBiz(cand, s.text.slice(m.index + m[0].length));
        if (business) break;
      }
      if (business) break;
    }
  }

  const mentionRx = new RegExp("\\b(?:spoke (?:to|with)|spoken (?:to|with)|talked (?:to|with)|talk to|speak (?:to|with)|ask for|call|reach|contact|text|told|and)\\s+(?:(?:my|our|the|his|her)\\s+(?:manager|boss|owner|husband|wife|son|daughter|partner|chef|gm|supervisor|maintenance (?:guy|man|person|lead)|kitchen manager|assistant manager|coworker|co-worker)\\s+)?(" + NAME_TOKEN + ")(?:\\s+(?:at|from|with|over at)\\s+" + BIZ_CAPTURE + ")?", 'g');
  for (const s of sentences) {
    let m;
    mentionRx.lastIndex = 0;
    while ((m = mentionRx.exec(s.text))) {
      const n = m[1];
      if (!isName(n) || (primary && primary.split(' ')[0] === n)) continue;
      if (CITIES.some((c) => c.startsWith(n)) || /^(Costco|Commercial|Burger)$/i.test(n)) continue;
      if (mentions.some((x) => x.name === n)) continue;
      mentions.push({ name: n, org: m[2] && /^[A-Za-z]/.test(m[2]) ? trimBiz(m[2]) : '', context: s.text, self: s.self });
    }
  }
  for (const sp of labeled.slice(1)) if (!mentions.some((x) => x.name === sp)) mentions.push({ name: sp, org: '', context: '', speaker: true });
  return { business, primary, mentions };
}

function cleanSentence(s) {
  let t = s.replace(UNCLEAR_RX, '').replace(/\b(?:uh+|um+|erm)\b[.,]*\s*/gi, '').replace(/\byou know,?\s*/gi, '').replace(/\s+([,.!?])/g, '$1');
  t = t.replace(/^(?:(?:hi|hello|hey|yeah|yes|so|okay|ok|well|and|but|oh|alright|all right)[,.!]?\s+)+/i, '');
  t = t.replace(/\.{2,}/g, '.').replace(/^[.,\s]+/, '').replace(/\s{2,}/g, ' ').trim();
  return cap(t);
}
function rewriteIssue(t) {
  let s = t;
  s = s.replace(/^i (?:was )?(?:just )?(?:calling|called|call) (?:about|regarding|because of)\s+/i, '');
  s = s.replace(/^i (?:was )?(?:just )?(?:calling|called) to\s+/i, 'Wants to ');
  s = s.replace(/^(?:i|we) (?:have|got|'ve got) (?:an?|the|our|my|some) (.+?) that (?:i|we) need(?:s)? (?:to get |to have |to be |be |get )?(?:repaired|fixed)\b/i, (_m, eq) => cap(eq) + ' needs repair');
  s = s.replace(/^we got an? (?:p\.?o\.?|purchase order) that came in,?\s*(?:for\s+)?(?:an?\s+)?(.+?)\.?$/i, (_m, what) => 'P.O. came in for a ' + what.replace(/^an?\s+/i, ''));
  s = s.replace(/^(?:we're|we are|they're|they are|i'm|i am) having (?:an?|some|a little)?\s*/i, '');
  s = s.replace(/^an? (problem|issue|trouble) with\b/i, (_m, w) => cap(w) + ' with');
  s = s.replace(/\b(?:our|my)\b/gi, 'the').replace(/\bthat's attached\b/gi, 'attached').replace(/\bwe're\b/gi, "they're").replace(/\bwe've got\b/gi, 'they have').replace(/\bwe are\b/gi, 'they are').replace(/\bWe've got\b/g, 'They have');
  return cap(s.replace(/\s{2,}/g, ' ').trim());
}
export function scoreSentence(t0) {
  const t = t0.replace(/\b(?:not a problem|no problem)\b/gi, '')
    .replace(/\b(?:go|going|goes|went|headed|heading|head|driving|drive|drove|come|coming|came)\s+down\s+(?:to|there|here)\b/gi, 'travel')
    .replace(/\b(?:go|going|goes|went|headed|heading|come|coming)\s+down\b(?=\s+(?:to|there)\b)/gi, 'travel');
  const eq = hasAny(t, EQUIPMENT);
  const pr = hasAny(t, PROBLEMS);
  const sv = hasAny(t, SERVICE_VERBS);
  const score = eq.length * 3 + pr.length * 2 + sv.length * 1.5;
  return { score, eq, pr, sv };
}


const EQUIP_PHRASE_RX = /\b(?:(?:walk[- ]in|reach[- ]in|bar|beer|wine|prep|keg|display|beverage)\s+)?(?:cooler|coolers|freezer|freezers|refrigerator|fridge)|condensing unit|condenser(?: fan)?|compressor|ice machine|ice maker|dish\s?machine|dishwasher|soda fountain|walk[- ]in|reach[- ]in|evaporator|fan motor|a\/c|air conditioner|exhaust fan|oven|fryer/i;
function symptomPhrases(t) {
  const out = [];
  const add = (x) => { if (!out.some((y) => y.includes(x) || x.includes(y))) out.push(x); };
  const rules = [
    [/\brunning(?:,? like,?)? (?:really |very )?hard\b/i, 'running hard'],
    [/\b(?:hitting|banging|knocking)\b/i, 'sounds like something is hitting inside'],
    [/\b(?:frozen up|froze up|freezing up)\b/i, 'possibly frozen up'],
    [/\b(?:iced up|icing up|iced over)\b/i, 'iced up'],
    [/\b(?:feels?|feels like|getting)(?:,? like)? warm\b|\bwarm\b/i, 'warm'],
    [/\bnot cooling\b|\bnot cold\b|\bwon'?t cool\b|\bisn'?t cooling\b/i, 'not cooling'],
    [/\bleak\w*\b/i, 'leaking'],
    [/\b(?:down|went down|gone down)\s+(?:since\s+)?last night\b/i, 'down since last night'],
    [/\b(?:went down|is down|are down|was down|were down)\b|(?<!go )(?<!going )(?<!goes )(?<!to )\bdown\b(?!\s+(?:to|there|here)\b)/i, 'down'],
    [/\b(?:tripping|tripped|breaker)\b/i, 'tripping'],
    [/\bwon'?t start\b|\bnot starting\b/i, "won't start"],
    [/\bnot working\b|\bdoesn'?t work\b|\bisn'?t working\b/i, 'not working'],
    [/\bnot running\b/i, 'not running'],
    [/\b(?:noise|noisy|loud|rattling|grinding|buzzing|squeal\w*)\b/i, 'making noise'],
    [/\bon the fritz\b/i, 'on the fritz'],
    [/\bnot holding\b|\bwon'?t hold\b/i, 'not holding temperature'],
  ];
  for (const [rx, label] of rules) if (rx.test(t)) add(label);
  // "down since last night" supersedes bare "down"
  if (out.includes('down since last night')) { const i = out.indexOf('down'); if (i >= 0) out.splice(i, 1); }
  return out;
}
function equipmentPhrase(t) {
  const m = t.match(EQUIP_PHRASE_RX);
  if (!m) return '';
  let eq = m[0].toLowerCase().replace(/\s+/g, ' ');
  // include a preceding location/qualifier like "freezer condensing unit"
  const idx = m.index;
  const pre = t.slice(Math.max(0, idx - 30), idx).match(/\b(freezer|cooler|walk[- ]in|reach[- ]in)\s+$/i);
  if (pre && !eq.startsWith(pre[1].toLowerCase())) eq = pre[1].toLowerCase() + ' ' + eq;
  if (/coolers$/.test(eq) === false && /\bcoolers\b/i.test(t) && /cooler$/.test(eq)) eq += 's';
  return eq;
}
function locationPhrase(t) {
  if (/\b(?:up )?on the roof\b|\brooftop\b/i.test(t)) return 'on the roof';
  return '';
}

function resolveRelative(phrase, callDate) {
  if (!callDate) return '';
  const p = phrase.toLowerCase();
  if (/\b(today|tonight|this (?:morning|afternoon|evening))\b/.test(p)) return fmtDate(callDate);
  if (/\btomorrow\b/.test(p)) return fmtDate(addDays(callDate, 1));
  if (/\bnext day\b/.test(p)) return fmtDate(addDays(callDate, 2));
  const d = p.match(/\b(this|next|on|by)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/);
  if (d) {
    let diff = (DAYS.indexOf(d[2]) - callDate.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    return fmtDate(addDays(callDate, diff));
  }
  if (/\b(this weekend|by the weekend)\b/.test(p)) {
    const diff = (6 - callDate.getDay() + 7) % 7;
    return fmtDate(addDays(callDate, diff)) + '–' + DAY_ABBR[0] + ' ' + addDays(callDate, diff + 1).getDate();
  }
  return '';
}

const HOUR_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const CLOCK_RX = /\b(?:(\d{1,2})(?::(\d{2}))?|(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+(thirty|fifteen))?)(?:\s*(o'?clock))?(?:\s*([ap])\.?\s?m\b\.?)?/gi;
function findClocks(t) {
  const out = [];
  let m;
  CLOCK_RX.lastIndex = 0;
  while ((m = CLOCK_RX.exec(t))) {
    const hasMarker = !!(m[5] || m[6]);
    const before = t.slice(Math.max(0, m.index - 12), m.index);
    if (!hasMarker && !/\b(?:at|by|around|about)\s+$/i.test(before)) continue;
    if (/^\s*(?:st|nd|rd|th)\b/.test(t.slice(m.index + m[0].length))) continue;
    const h = m[1] ? +m[1] : HOUR_WORDS[m[3].toLowerCase()];
    if (!(h >= 1 && h <= 12)) continue;
    const min = m[2] ? +m[2] : m[4] ? (m[4].toLowerCase() === 'thirty' ? 30 : 15) : 0;
    out.push({ h, min, ampm: m[6] ? m[6].toLowerCase() + 'm' : '', index: m.index });
  }
  return out;
}
function fmtClock(c) {
  const mm = String(c.min).padStart(2, '0');
  if (c.ampm) return c.h + ':' + mm + ' ' + c.ampm.toUpperCase();
  return c.h + ':' + mm;
}
function summarizeAppointment(sentences, text, callDate) {
  // Don't override calls with date ranges, ordinal dates or deadlines; the clause logic handles those.
  if (/\b(?:\d{1,2}(?:st|nd|rd|th)|weekend|next day|next week|either)\b/i.test(text)) return null;
  const dayRx = /\b(today|tonight|tomorrow|(?:this |next |on )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;
  // Requested day: the first day a caller asks for service (ignore "we'll be fine today" style remarks).
  let day = null;
  for (const s of sentences) {
    for (const cl of s.text.split(/,\s+|;\s+|\bbut\b/i)) {
      const d = cl.match(dayRx);
      if (!d) continue;
      if (/\b(fine|okay|ok|good|manage|survive|make it)\b[^.]*\b(today|tonight)\b/i.test(cl) && /^(today|tonight)$/i.test(d[1])) continue;
      if (/\b(?:open|opens|closed|recorded)\b/i.test(cl)) continue;
      day = d[1].toLowerCase();
      break;
    }
    if (day) break;
  }
  // Agreed/proposed clock time: prefer a confirmation ("I'll be there at nine", "come by tomorrow, 8 o'clock a.m.").
  let clock = null;
  const confirmRx = /\b(?:i'?ll be there|i will be there|be there|see you|come by|come out|come in|we can come|swing by|stop by|how about|let'?s say|make it)\b/i;
  for (const s of sentences) {
    if (!confirmRx.test(s.text)) continue;
    const cs = findClocks(s.text);
    if (cs.length) clock = cs[cs.length - 1];
  }
  if (!clock) {
    const all = sentences.flatMap((s) => (/\b(?:open|opens|office|recorded)\b/i.test(s.text) ? [] : findClocks(s.text)));
    if (all.length === 1) clock = all[0];
  }
  if (!clock || (!day && !clock.ampm)) return null;
  if (clock && !clock.ampm) {
    // No AM/PM spoken: service visits at 6–11 are morning; otherwise leave it without AM/PM.
    if (clock.h >= 6 && clock.h <= 11) clock = { ...clock, ampm: 'am' };
    else if (clock.h === 12) clock = { ...clock, ampm: 'pm' };
  }
  let dayStr = '';
  if (day) {
    dayStr = cap(day.replace(/^(?:on)\s+/, ''));
    const r = resolveRelative(day, callDate);
    if (r) dayStr += ' (' + r + ')';
  }
  let out = dayStr ? dayStr + ' at ' + fmtClock(clock) : 'At ' + fmtClock(clock);
  if (/\b(?:OT|overtime|over time)\b/.test(text)) out += '; OT mentioned';
  return out;
}

export function parseLocalDate(s) {
  if (s instanceof Date) return s;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

/**
 * @param {string} transcript raw English transcript (labels like "Carson:" optional)
 * @param {{providedPhone?: string, callDate?: Date|string|null, detectedLanguage?: string, translated?: boolean}} opts
 */
export function extractServiceNote(transcript, opts = {}) {
  const parsed = parseTranscript(transcript);
  const sentences = splitRunOns(parsed.sentences);
  const callDate = opts.callDate ? parseLocalDate(opts.callDate) : null;
  const { business, primary, mentions } = extractPeopleAndBusiness(parsed);

  const spoken = extractPhones(parsed.text);
  const split = extractSplitPhones(parsed.text);
  for (const p of split.found) if (!spoken.some((x) => x.digits === p.digits)) spoken.push(p);
  const provided = normalizeProvidedPhone(opts.providedPhone);
  const phones = [];
  if (provided) phones.push(provided);
  for (const p of spoken) if (!phones.some((x) => x.digits === p.digits)) phones.push(p);

  const additional = [];
  for (const mtn of mentions) {
    if (OFFICE_NAMES.includes(mtn.name.toLowerCase()) || mtn.self) continue;
    const at = mtn.context ? mtn.context.indexOf(mtn.name) : -1;
    const own = mtn.context ? extractPhones(mtn.context).find((p) => p.index > at && p.index - at < 60) : null;
    const before = at >= 0 ? mtn.context.slice(Math.max(0, at - 25), at) : '';
    const contactish = /\b(?:call|reach|contact|text|ask for|talk to|speak (?:to|with))\s+(?:(?:my|our|the|his|her)\s+[\w -]+?\s+)?$/i.test(before);
    if (own || mtn.speaker || contactish) {
      if (own) {
        const idx = phones.findIndex((x) => x.digits === own.digits);
        if (idx >= 0 && phones.length > 1) phones.splice(idx, 1);
      }
      additional.push({ name: mtn.name + (mtn.org ? ' (' + mtn.org + ')' : ''), number: own ? formatPhone(own) : 'Not given' });
    }
  }
  const additionalNames = new Set(additional.map((a) => a.name.split(' ')[0]));

  // Issue
  const scored = sentences.map((s, i) => ({ ...s, i, ...scoreSentence(s.text) })).filter((s) => !s.self && s.score > 0);
  // rank: keyword score, minus penalties for return/shipping logistics and long rambling sentences
  const symptomBonus = (t) => Math.min(3, symptomPhrases(t).length) * 2;
  const rank = (s) => s.score + symptomBonus(s.text) - (RETURN_RX.test(s.text) ? 2.5 : 0) - (TICKET_RX.test(s.text) ? 1.5 : 0) - Math.max(0, s.text.length - 140) / 60
    - (CARSON_RX.test(s.text) ? 6 : 0) - (OTHER_JOB_RX.test(s.text) ? 4 : 0) - (/\?\s*$/.test(s.text) && !SYMPTOM_RX.test(s.text) ? 2 : 0);
  const order = [...scored].sort((a, b) => rank(b) - rank(a) || a.i - b.i);
  let issue = '';
  const used = new Set();
  const issueText = (p) => {
    let t = cleanSentence(p.text);
    t = t.replace(/^(?:again|anyway)[,.]?\s+/i, '');
    // "I'm not a pro like you guys, but that's just my guess and it's leaking ..." -> "it's leaking ..."
    t = t.replace(/^.*?\b(?:just|only)\s+(?:my|the|a)\s+guess\b[,.]?\s*(?:and|but)?\s*/i, '');
    // run-on (missing punctuation): drop a leading "This is <business> I have ..." intro before the equipment
    t = t.replace(/^(?:hello[,.!]?\s*)*(?:this is|it's)\b[^.?!]{0,60}?\b(?=(?:I|we)\s+(?:have|got|'ve got)\b)/i, '');
    // run-on: cut a trailing scheduling tail ("... Please come tomorrow ...") off the issue
    const tail = t.search(/\b(?:please\s+)?(?:come|send someone|send somebody)\b[^.?!]{0,30}\b(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i);
    if (tail > 15 && scoreSentence(t.slice(0, tail)).eq.length) t = t.slice(0, tail).trim();
    const bm = t.match(/^(.*?),\s*but\s+(.*)$/i);
    if (bm && scoreSentence(bm[1]).eq.length === 0 && scoreSentence(bm[2]).score > 0) t = cap(bm[2]);
    return rewriteIssue(cap(t)).replace(/[.!?]+$/, '');
  };
  if (order.length) {
    const top = order[0];
    used.add(top.text);
    const parts = [top];
    const second = order.find((s) => s !== top && !CARSON_RX.test(s.text) && !OTHER_JOB_RX.test(s.text) && s.score >= 2 && (s.eq.length || s.sv.length || s.pr.some((p) => p !== 'again')) && !/\bmy name\b|\bname is\b/i.test(s.text) && issueText(s).length < 140 && (s.pr.some((p) => !top.pr.includes(p)) || s.eq.some((e) => !top.eq.includes(e)) || s.sv.some((e) => !top.sv.includes(e))) && !RETURN_RX.test(s.text) && !TICKET_RX.test(s.text));
    if (second && issueText(top).length < 160) { parts.push(second); used.add(second.text); }
    parts.sort((a, b) => a.i - b.i);
    issue = parts.map(issueText).map((x, k) => (k ? x.charAt(0).toLowerCase() + x.slice(1) : x)).join('; ');
  }
  if (!issue) {
    const any = sentences.map((s, i) => ({ ...s, i, ...scoreSentence(s.text) })).filter((s) => s.score > 0).sort((a, b) => b.score - a.score)[0];
    if (any) issue = issueText(any);
  }
  // Short summary (equipment + symptom) when the picked issue is a raw run-on quote, or when a customer symptom is clearer than the pick.
  {
    const picked = issue;
    const pickedBad = CARSON_RX.test(picked) || OTHER_JOB_RX.test(picked) || picked.length > 120;
    const cands = sentences.map((s, i) => ({ ...s, i })).filter((s) => !s.self && !CARSON_RX.test(s.text) && !OTHER_JOB_RX.test(s.text));
    const symSents = cands.filter((s) => symptomPhrases(s.text).length && !RETURN_RX.test(s.text) && !TICKET_RX.test(s.text));
    const pickedHasSymptom = symptomPhrases(picked).length > 0;
    if (symSents.length) {
      const first = symSents[0];
      // equipment: from the symptom sentence, else the nearest earlier/later customer sentence naming equipment
      let eq = equipmentPhrase(first.text);
      let loc = locationPhrase(first.text);
      if (!eq || !loc) {
        for (const s of cands) {
          if (!eq) { const e = equipmentPhrase(s.text); if (e) eq = e; }
          if (!loc) loc = locationPhrase(s.text);
        }
      }
      // prefer a more specific equipment phrase ("condensing unit") over a generic one ("freezer") if both are mentioned by the customer
      const specific = cands.map((s) => equipmentPhrase(s.text)).find((e) => /condensing unit|condenser|compressor|evaporator/.test(e));
      if (specific && (!eq || /^(?:freezer|cooler|refrigerator|fridge)$/.test(eq))) eq = specific;
      const syms = [];
      for (const s of symSents) for (const p of symptomPhrases(s.text)) if (!syms.some((y) => y.includes(p) || p.includes(y))) syms.push(p);
      if (eq && (pickedBad || !pickedHasSymptom || syms.length >= 2 || /^(?:hey|hi|hello|we have|i have|we've|i've)\b/i.test(picked.trim()) || /\b(?:the|a) the\b|,/.test(picked))) {
        let sum = cap(eq) + (loc ? ' ' + loc : '') + ' ' + syms.slice(0, 3).join(', ');
        sum = sum.replace(/\s+/g, ' ').trim();
        issue = sum;
      }
    }
  }
  const roomM = parsed.text.match(/\brooms?\b[\s\S]{0,140}/i);
  if (roomM) {
    const windowText = roomM[0].replace(/\d{3}[-.\s]\d{3}[-.\s]\d{4}/g, '').replace(/\b\d{1,2}(?::\d{2})?\s*(?:o'?clock|a\.?m|p\.?m)/gi, '');
    const rooms = [...new Set(windowText.match(/\b\d{3,5}[A-Z]?\b/g) || [])];
    if (rooms.length) issue = (issue ? issue + '. ' : '') + 'Rooms: ' + rooms.join(', ');
  }
  if (issue.length > 320) issue = issue.slice(0, 317).replace(/\s+\S*$/, '') + '…';

  // Timing: keep only the clauses that carry a time/date/urgency phrase.
  const callerT = [];
  const selfT = [];
  let urgent = false;
  const resolved = [];
  for (const s of sentences) {
    const t = s.text;
    if (URGENT_RX.test(t) && !s.self) urgent = true;
    if (!TIMING_RX.test(t)) continue;
    if (s.self && /\b(office opens|still driving|being recorded)\b/i.test(t)) continue;
    if (/\b(?:call me back|phone number is)\b/i.test(t) && !/\b(today|tomorrow|morning|afternoon|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(t)) continue;
    const clauses = t.split(/,\s+|;\s+|\s+(?=because\b)/i);
    const kept = [];
    let prevKept = -2;
    clauses.forEach((cl, k) => {
      if (!TIMING_RX.test(cl)) return;
      let c = cleanSentence(cl).replace(/(?<!\b[ap]\.m)[.!?]+$/i, '');
      if (!c) return;
      if (c.length > 130) c = c.slice(0, 127).replace(/\s+\S*$/, '') + '…';
      if (prevKept === k - 1 && kept.length) kept[kept.length - 1] += ', ' + c.charAt(0).toLowerCase() + c.slice(1);
      else kept.push(c);
      prevKept = k;
    });
    for (const c of kept) {
      const bucket = s.self ? selfT : callerT;
      if (![...callerT, ...selfT].some((x) => x.toLowerCase().includes(c.toLowerCase()))) bucket.push(c);
    }
    const rx = new RegExp(TIMING_RX.source, 'gi');
    let m;
    while ((m = rx.exec(t))) {
      const r = resolveRelative(m[0], callDate);
      const key = m[0].toLowerCase().trim().replace(/^(?:on|by)\s+/, '');
      if (r && !resolved.some((x) => x.startsWith(key + ' '))) resolved.push(key + ' = ' + r);
    }
  }
  // Prefer clauses with a concrete day/deadline.
  const pri = (c) => (/\b(need|by|for|come|schedule|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|\d+(?:st|nd|rd|th))\b/i.test(c) ? 0 : 1);
  const timing = [...callerT.map((c, i) => ({ c, i, p: pri(c) }))].sort((a, b) => a.p - b.p || a.i - b.i).slice(0, 3).sort((a, b) => a.i - b.i).map((x) => x.c);
  if (selfT.length) timing.push('Carson: ' + selfT[0]);
  let timingStr = timing.join('. ');
  if (resolved.length) timingStr += (timingStr ? ' ' : '') + '(' + resolved.join('; ') + ')';
  if (urgent) timingStr = 'URGENT. ' + timingStr;
  if (!timingStr) timingStr = 'Not stated';

  // Concise appointment summary: "Tomorrow (Sun Dec 13) at 9:00 AM" when the call settles on a day and a clock time.
  const concise = summarizeAppointment(sentences, parsed.text, callDate);
  if (concise) timingStr = (urgent && !/^URGENT/.test(concise) ? 'URGENT. ' : '') + concise;


  // Same-day visit summary: "Today (Sun Dec 13), OT; ~2 hrs, one call ahead; Carson will call when on the way".
  if (!concise && /\btoday\b/i.test(parsed.text) && !/\b(?:tomorrow|next day|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)\b/i.test(parsed.text.replace(/\btoday\b/gi, ''))) {
    const T = parsed.text;
    const parts = [];
    let day = 'Today';
    if (callDate) day += ' (' + fmtDate(callDate) + ')';
    const otAsked = /\b(?:overtime|over time|OT)\b/.test(T);
    if (otAsked) day += /\b(?:no|not|without)\s+(?:overtime|OT)\b/i.test(T) ? '' : ', OT';
    parts.push(day);
    const eta = [];
    const hrs = T.match(/\b(?:couple|two|2|few|three|3|one|1)\s+(?:of\s+)?hours?\b/i);
    if (hrs) {
      const w = hrs[0].toLowerCase();
      eta.push(/couple|two|2/.test(w) ? '~2 hrs' : /few|three|3/.test(w) ? '~3 hrs' : '~1 hr');
    }
    if (/\b(?:one|1|a) call ahead\b|\bcall ahead of you\b/i.test(T)) eta.push('one call ahead');
    else if (/\b(?:different|another|other) call right now\b|\bheaded to (?:a |an )?(?:different|another|other) call\b|\bfinish(?:ed)? (?:this|my current) call\b/i.test(T)) eta.push('after current call');
    if (eta.length) parts.push(eta.join(', '));
    if (/\b(?:give me|call me) a? ?call\b[^.?!]{0,40}\bon (?:your|the) way\b|\bcall (?:me|us)\b[^.?!]{0,30}\bwhen you(?:'re| are) on (?:your|the) way\b/i.test(T)) parts.push('Carson will call when on the way');
    if (parts.length > 1 || otAsked) timingStr = (urgent ? 'URGENT. ' : '') + parts.join('; ');
  }

  // Notes
  const notes = [];
  const siteRx = new RegExp("\\b(?:at|for|to)\\s+((?:Costco|Safeway|Walmart|Target|Save Mart|Nob Hill|Raley's|Lucky|Smart & Final|Starbucks|McDonald's|Taco Bell|Chipotle|Whole Foods|Trader Joe's|Sprouts|[A-Z][a-z]+)\\s+(?:#|number\\s+|no\\.?\\s*|store\\s+)?(\\d{2,5}))(?:\\s+in\\s+(" + CITIES.map(escRx).join('|') + "))?");
  const site = parsed.text.match(siteRx);
  if (site && !/^(?:Room|Rooms|Extension|Ext|Suite)$/i.test(site[1].split(/\s+/)[0])) notes.push('Site: ' + site[1].replace(/\s+(?:#|number\s+|no\.?\s*|store\s+)?(\d{2,5})$/, ' #$1') + (site[3] ? ', ' + site[3] : ''));
  const model = parsed.text.match(/\bmodel(?: number| no\.?| #)?(?: is)?\s*([A-Z0-9][A-Z0-9-]{2,})/i);
  if (model && /\d/.test(model[1])) notes.push('Model: ' + model[1].toUpperCase());
  const serial = parsed.text.match(/\bserial(?: number| no\.?| #)?(?: is)?\s*([A-Z0-9][A-Z0-9-]{3,})/i);
  if (serial && /\d/.test(serial[1])) notes.push('Serial: ' + serial[1].toUpperCase());
  const po = parsed.text.match(/\b(?:p\.?\s?o\.?|purchase order)(?: number| #| no\.?)?(?: is)?\s*#?\s*(\d{3,})/i);
  if (po) notes.push('PO #' + po[1]);
  const pickNote = (rx, label, max = 1) => {
    const hits = sentences.filter((s) => rx.test(s.text) && !used.has(s.text)).slice(0, max);
    for (const h of hits) {
      used.add(h.text);
      let c = cleanSentence(h.text).replace(/[.!?]+$/, '');
      if (c.length > 150) c = c.slice(0, 147).replace(/\s+\S*$/, '') + '…';
      notes.push((label ? label + ': ' : '') + (h.self ? 'Carson said: ' : '') + c);
    }
  };
  pickNote(RETURN_RX, 'Return/ship', 3);
  pickNote(TICKET_RX, '', 1);
  const priorS = sentences.find((s) => !s.self && /\byou (?:folks |guys |all )?(?:have been|were|came|was) (?:out|here|by)\b|\blast time\b|\bsame (?:problem|issue)\b/i.test(s.text));
  if (priorS) {
    const ago = priorS.text.match(/\b(?:a couple(?: of)?|a few|two|three|\d+)\s+(?:days|weeks|months)\s+ago\b|\blast (?:week|month|time)\b/i);
    notes.push('Repeat call: tech was out before' + (ago ? ' (' + ago[0] + ')' : ''));
  }
  const cb = sentences.filter((s) => CALLBACK_RX.test(s.text) && !s.self);
  if (cb.length) {
    const pick = cb.find((s) => /\d{3}/.test(s.text)) || cb[0];
    let c = cleanSentence(pick.text).replace(/[.!?]+$/, '');
    if (c.length > 160) c = c.slice(0, 157).replace(/\s+\S*$/, '') + '…';
    if (/\bon (?:your|the) way\b/i.test(pick.text)) notes.push('Callback: caller asked Carson to call when on the way');
    else if (/\b(?:in the morning|tomorrow morning)\b/i.test(pick.text)) notes.push('Callback: caller asked for a call back in the morning');
    else notes.push('Callback: ' + c);
  } else {
    const carsonCb = sentences.find((s) => s.self && /\b(call (?:you|him|her) back|give you a call|have (?:them|somebody|someone))\b/i.test(s.text));
    if (carsonCb) notes.push('Carson said: ' + cleanSentence(carsonCb.text).replace(/[.!?]+$/, ''));
  }
  const otherMentions = mentions.filter((m) => !additionalNames.has(m.name) && !OFFICE_NAMES.includes(m.name.toLowerCase()) && !m.self);
  if (otherMentions.length) notes.push('Mentioned: ' + otherMentions.map((m) => m.name + (m.org ? ' (' + m.org + ')' : '')).join(', '));
  const officeTalk = parsed.text.match(/\b(Trish|Trisha)\b/);
  if (officeTalk) notes.push('Office contact mentioned: ' + officeTalk[1]);
  if (opts.detectedLanguage && opts.translated) notes.push('Translated from ' + opts.detectedLanguage + ' on-device; double-check names and numbers');
  const unclear = parsed.text.match(UNCLEAR_RX);
  if (unclear) notes.push('Unclear: ' + unclear.length + ' part(s) of the audio, see transcript');
  let partial = phones.length ? [] : extractPartialPhones(parsed.text);
  if (!phones.length && !partial.length && split.partial.length) partial = split.partial;
  if (partial.length) notes.push('Callback number was not heard clearly: check the recording');
  else if (!phones.length) notes.push('No callback number given');
  if (!primary) notes.push('No contact name given');

  let numberStr = phones.length ? formatPhone(phones[0]) : partial.length ? 'Unclear: heard "' + partial[0].heard + '" (' + partial[0].digits.length + ' digits, should be 10), check recording' : 'Not given';
  if (phones.length > 1) numberStr += ' / ' + phones.slice(1).map(formatPhone).join(' / ');

  return {
    business: business || 'Not stated',
    primaryContact: primary || 'Not stated',
    number: numberStr,
    additionalContacts: additional,
    issue: issue || 'Not stated',
    timing: timingStr,
    notes: notes.length ? notes.join('. ').replace(/\.\./g, '.') + '.' : 'None',
    transcript: parsed.text,
  };
}

export function toMarkdown(n) {
  const lines = [];
  lines.push('**Business:** ' + (n.business || 'Not stated'));
  lines.push('**Primary contact:** ' + (n.primaryContact || 'Not stated'));
  lines.push('**Number:** ' + (n.number || 'Not given'));
  const extra = (n.additionalContacts || []).filter((a) => a && a.name && a.name.trim());
  if (extra.length) {
    lines.push('**Additional contacts:**');
    for (const a of extra) lines.push('- ' + a.name.trim() + ' – ' + ((a.number || '').trim() || 'Not given'));
  }
  lines.push('**Issue:** ' + (n.issue || 'Not stated'));
  lines.push('**Timing:** ' + (n.timing || 'Not stated'));
  lines.push('**Notes:** ' + (n.notes || 'None'));
  lines.push('');
  lines.push('<details>');
  lines.push('<summary>Full transcript (English)</summary>');
  lines.push('');
  lines.push((n.transcript || '').trim() || '[no speech detected]');
  lines.push('');
  lines.push('</details>');
  return lines.join('\n');
}

export function toPlainText(n) {
  const lines = [];
  lines.push('Business: ' + (n.business || 'Not stated'));
  lines.push('Primary contact: ' + (n.primaryContact || 'Not stated'));
  lines.push('Number: ' + (n.number || 'Not given'));
  const extra = (n.additionalContacts || []).filter((a) => a && a.name && a.name.trim());
  if (extra.length) {
    lines.push('Additional contacts:');
    for (const a of extra) lines.push('- ' + a.name.trim() + ' – ' + ((a.number || '').trim() || 'Not given'));
  }
  lines.push('Issue: ' + (n.issue || 'Not stated'));
  lines.push('Timing: ' + (n.timing || 'Not stated'));
  lines.push('Notes: ' + (n.notes || 'None'));
  lines.push('');
  lines.push('Full transcript (English):');
  lines.push((n.transcript || '').trim() || '[no speech detected]');
  return lines.join('\n');
}
