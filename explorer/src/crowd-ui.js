// How full the stands are, in the RF what-if pane. Part of the design (model.crowd), shown only for a site with seating. A full house is the
// default and is stored as nothing, so a design that never touched it stays as it was, fingerprint included.
import { CROWD_DB, crowdShare, hasSeating } from '../../engine/src/seating.mjs';

export function setCrowd(model, share) { const { crowd, ...rest } = model; return share >= 1 ? rest : { ...rest, crowd: Math.max(0, share) }; }
// host: { box, el, model(), commit(model, what) }
export function crowdPane({ box, el, model, commit }) {
  const m = model(); box.hidden = !hasSeating(m); if (box.hidden) { box.replaceChildren(); return; }
  const now = crowdShare(m, m.rooms.find((r) => r.seating)), pick = el('select', { id: 'crowd', onchange: (e) => commit(setCrowd(model(), +e.target.value), 'crowd in the stands') }, [[1, 'Full'], [0.5, 'Half full'], [0, 'Empty']].map(([v, t]) => el('option', { value: v }, t)));
  pick.value = String(now); box.replaceChildren(el('h4', {}, 'Crowd'), el('label', { class: 'rfr', for: 'crowd' }, el('span', {}, 'People in the stands'), pick),
    el('p', { class: 'note' }, `A full stand takes ${CROWD_DB} dB off the signal, the median measured at 5 GHz in a full stadium. Half full is assumed to take half of it, and 2.4 and 6 GHz the same as 5 GHz.`));
}
