// Verify a drafted vendor profile against the fetched source text. Every value object must carry a quote found in a source, and every
// number and word of its value must appear in that quote. Anything else is nulled with a note: the model may propose, only the source can confirm.
// verifyProfile(draft, sources) mutates draft and returns the report as [path, 'verified' | 'REJECTED' | 'empty', detail] rows.
const norm = (t) => t.replace(/\s+/g, ' ').toLowerCase();

export function verifyProfile(draft, sources) {
  const report = [];
  const visit = (o, path) => {
    if (!o || typeof o !== 'object') return;
    if ('value' in o && 'source' in o) {
      if (o.value === null || o.value === undefined) { report.push([path, 'empty', '']); return; }
      // The quote is what is checked, so the source is whichever fetched text contains it (models often copy the schema's "ds" id).
      const q = String(o.quote || ''), holds = (s) => s && q.length >= 4 && norm(s.text).includes(norm(q));
      const src = [sources.find((s) => s.id === o.source), ...sources].find(holds);
      // Each number in the value must appear as a number in the quote (4 matches "4.0 dBi", not the 4 inside "2.4 GHz").
      const asNums = (t) => (String(t).match(/-?\d+(\.\d+)?/g) || []).map(Number), quoted = asNums(q);
      // ...and each word of a text value must appear in the quote ("internal omni" is not supported by the quote "Antenna").
      const yesNo = typeof o.value === 'boolean'; // a quote can only show where to look, so the report asks for a reader
      const numOk = yesNo || asNums(o.value).every((n) => quoted.includes(n)) && (String(o.value).toLowerCase().match(/[a-z]{3,}/g) || []).every((w) => norm(q).includes(w));
      if (src && numOk) { o.source = src.id; report.push([path, 'verified', yesNo ? `${o.value} (quote found; a person must read it)` : String(o.value)]); }
      else { report.push([path, 'REJECTED', `${o.value} (${!src ? 'quote not in any source' : 'number not in quote'})`]); o.note = `model proposed ${JSON.stringify(o.value)}; not confirmed in the source text`; o.value = null; o.source = null; }
      return;
    }
    for (const [k, v] of Object.entries(o)) if (k !== 'sources') visit(v, path ? `${path}.${k}` : k);
  };
  visit(draft, '');
  return report;
}
