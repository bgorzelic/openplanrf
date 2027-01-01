// What pdf.js needs beside its own code to draw scanned pages: the decoders for fax-style black-and-white images (JBIG2 and CCITT, jbig2.wasm) and for
// JPEG 2000 (openjpeg.wasm). pdf.js would fetch them from a server; here they come from this file.
const kept = (b64) => { let bin = null; return () => (bin ??= Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))).slice(); }; // a new copy each time: pdf.js hands the bytes over to its worker

// files: {name: base64}. The class that getDocument() takes as BinaryDataFactory, together with useWorkerFetch: false.
export function binaryData(files) {
  const read = new Map(Object.entries(files).map(([name, b64]) => [name, kept(b64)]));
  return class { async fetch({ filename }) { const f = read.get(filename); if (!f) throw new Error(`${filename} is not built into the importer`); return f(); } };
}

// How many images of a drawn page pdf.js gave up on: it draws nothing for them, keeps an empty entry and reports no error.
export const lostImages = (page) => new Set([...page.objs, ...page.commonObjs].filter(([, data]) => data === null).map(([id]) => id)).size;
export const lostNote = (n) => (n ? `${n === 1 ? 'An image on this page' : `${n} images on this page`} could not be decoded and ${n === 1 ? 'is' : 'are'} missing from the plan. Save the page as a PNG in a PDF viewer and open that instead.` : null);
