// "Describe your site": turn a sentence into a draft project (scenario, floors, name) that the user confirms before anything is created.
// A language model proposes when one is reachable; keywords answer when it is not. Pure and DOM-free so node tests cover it.
// Nothing here creates a project: the caller shows the draft and the user decides.
import { streamChat } from './assistant.js';
import { ROOM_TYPES, parseProgram, groundProgram, plainBrief } from './program.js';

export const MAX_BRIEF = 600;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const WORDS = { single: 1, double: 2, triple: 3 }; // plainBrief has turned the other number words into digits

export const intakeSystem = (scenarios) => `You turn a one-sentence description of a building into a starting point for a Wi-Fi design tool.
Reply with ONE JSON object and nothing else: {"scenario": <one of ${scenarios.map((s) => `"${s.id}"`).join(', ')}>, "floors": <integer, at most the scenario's limit>, "name": <short project name, at most 60 characters>, "reason": <one short sentence>, "rooms": [{"type": <room type>, "count": <integer>, "w": <metres>, "d": <metres>, "clients": <people per room>, "floor": <integer>}]}.
Scenarios: ${scenarios.map((s) => `${s.id} = ${s.name} (usually ${s.floors} floors, at most ${s.maxFloors ?? 8}): ${s.blurb}`).join(' ')}
Pick the closest scenario; use "blank" when none fits. If the description gives a number of floors or storeys use it, otherwise use the scenario's usual count. Never invent details the description does not contain.
In "rooms" list only rooms the description names with a number, or a single one ("a gym"); leave out w, d, clients and floor unless they are stated, and use [] when no rooms are named. Room types: ${ROOM_TYPES.map((t) => t.id).join(', ')}.`;

// First balanced-looking JSON object in a reply (models wrap it in prose or a fence), validated against the allowed scenarios. null when unusable.
// brief: with it, the reply's room list is kept as far as the sentence supports it.
export function parseIntake(text, scenarios, brief) {
  const m = /\{[\s\S]*\}/.exec(String(text ?? '')); if (!m) return null;
  let o; try { o = JSON.parse(m[0]); } catch { return null; }
  const sc = scenarios.find((s) => s.id === o?.scenario); if (!sc) return null;
  const f = Number(o.floors), floors = Number.isFinite(f) ? clamp(Math.round(f), 1, sc.maxFloors ?? 8) : sc.floors;
  const name = String(o.name ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || sc.name;
  const program = brief ? groundProgram(o, brief) : null;
  return { scenario: sc.id, floors, name, reason: String(o.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), ...(program ? { program } : {}) };
}

// Keyword answer for when no model is reachable. Always returns something valid; says which words it used.
export function guessIntake(brief, scenarios) {
  const b = plainBrief(brief), has = (re) => re.test(b);
  // most specific first: a "hospital with offices" is a hospital
  const id = has(/\b(ball ?park|baseball)\b/) ? 'ballpark'
    : has(/\b(big|large|huge|major|two[- ]tier(ed)?)\b[^.]*\bstadium\b|\b([4-9]\d|1\d\d)[, ]?000\b[^.]*\bstadium\b/) ? 'big-stadium'
    : has(/\b(stadium|arena|coliseum|sports venue)\b/) ? 'stadium'
    : has(/\b(data ?cent(er|re)|datacenter|colo(cation)?|server room)\b/) ? 'data-center'
    : has(/\b(hospital|clinic|medical|surgery|urgent care|health ?care)\b/) ? 'hospital'
    : has(/\b(airport|terminal|transit|train station|bus station|rail)\b/) ? 'airport'
    : has(/\b(hotel|resort|motel|inn|lodge)\b/) ? 'hotel'
    : has(/\b(apartments?|condos?|multi-?family|residential|housing|dorm(itory)?)\b/) ? 'apartment'
    : has(/\b(mall|shopping|retail|store|shops?)\b/) ? 'mall'
    : has(/\b(high-?rise|tower|skyscraper)\b/) ? 'high-rise'
    : has(/\b(school|classroom|k-?12|elementary|primary|middle school|high school|campus|district)\b/) ? 'school'
    : has(/\b(warehouse|depot|distribution|logistics|stockroom|high-?bay|factory)\b/) ? 'warehouse'
    : has(/\b(office|desks?|coworking|workspace|studio)\b/) ? 'office' : 'blank';
  const sc = scenarios.find((s) => s.id === id) ?? scenarios.find((s) => s.id === 'blank') ?? scenarios[scenarios.length - 1];
  const num = /(\d+)\s*[- ]?(?:floors?|storeys?|stories|story|levels?)\b/.exec(b), word = new RegExp(`\\b(${Object.keys(WORDS).join('|')})[- ](?:floors?|storeys?|stories|story|level|levels)\\b`).exec(b);
  const floors = clamp(num ? +num[1] : word ? WORDS[word[1]] : sc.floors, 1, sc.maxFloors ?? 8);
  const named = /^\s*(?:a|an|the)?\s*([a-z0-9][a-z0-9 \-']{2,40}?)(?:,|\.| with | for | of |$)/i.exec(String(brief ?? '')), name = (named ? named[1] : sc.name).replace(/\s+/g, ' ').trim();
  return { scenario: sc.id, floors, name: name.charAt(0).toUpperCase() + name.slice(1, 60), reason: `Matched on keywords: ${sc.name.toLowerCase()}${num || word ? `, ${floors} floors from your wording` : `, the usual ${sc.floors} floors`}.` };
}

// Rooms named in the sentence make the draft a layout of those rooms (draft.program); without any, it is a template as before. The keyword reader goes
// first because the same sentence then always gives the same rooms; a model's list is used only where keywords found none.
// Always resolves to a draft: { draft, source: 'model' | 'keywords', model?, note? }. A reachable model that answers badly falls back to keywords with the reason stated.
export async function draftProject({ brief, settings, scenarios, fetchImpl = fetch, signal }) {
  const text = String(brief ?? '').trim().slice(0, MAX_BRIEF); if (!text) throw new Error('Describe the site in a sentence, for example "a three-storey primary school".');
  const read = parseProgram(text), guess = () => { const g = guessIntake(text, scenarios); return read ? { ...g, program: read } : g; };
  if (!settings?.model) return { draft: guess(), source: 'keywords', note: read ? 'Read from your sentence by keywords, no model used.' : 'No model is set, so this is a keyword match.' };
  try {
    const reply = await streamChat({ endpoint: settings.endpoint, model: settings.model, apiKey: settings.apiKey, signal, messages: [{ role: 'system', content: intakeSystem(scenarios) }, { role: 'user', content: text }] }, fetchImpl);
    const d = parseIntake(reply, scenarios, text);
    if (d) return { draft: read ? { ...d, program: read } : d, source: 'model', model: settings.model };
    return { draft: guess(), source: 'keywords', note: `${settings.model} did not return a usable answer, so this is a keyword match.` };
  } catch (e) { if (e.name === 'AbortError') throw e; return { draft: guess(), source: 'keywords', note: `${e.message} This is a keyword match instead.` }; }
}
