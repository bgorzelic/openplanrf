// The model connection inside the Ask panel: markup as pure strings (testable in node). agent-panel.js wires it from the data-ai-* attributes.
import { leavesThisComputer } from './assistant.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SUMMARY = 'a summary of this design (device ids, room names, check results, coverage figures)';
export const hostOf = (endpoint) => { try { return new URL(/^https?:/i.test(endpoint) ? endpoint : `http://${endpoint}`).host || 'the endpoint'; } catch { return 'the endpoint'; } }; // called on every keystroke, so a half-typed URL must not throw
export const privacyNote = (endpoint) => (leavesThisComputer(endpoint)
  ? `Each question for the model sends ${SUMMARY} to ${hostOf(endpoint)}, which is not this computer. Floor plan images are never sent.`
  : `The endpoint is on this computer: nothing leaves it. Each question for the model sends ${SUMMARY} to that local server.`);

export function connectionHtml(s) {
  return `<summary>Language model <span data-ai-name>${esc(s.model || 'not connected')}</span></summary>
<p class="note">Optional. Without one, the planner still answers from the design and works out fixes. A model adds open questions and plain-language write-ups.</p>
<label class="aglab">Endpoint (any OpenAI-compatible server)<input type="text" data-ai-endpoint value="${esc(s.endpoint)}" placeholder="http://localhost:11434/v1" autocomplete="off" spellcheck="false"></label>
<label class="aglab">Model<input type="text" data-ai-model list="ai-models" value="${esc(s.model)}" placeholder="choose after Check connection" autocomplete="off" spellcheck="false"><datalist id="ai-models"></datalist></label>
<label class="aglab">API key (optional, kept for this session only)<input type="password" data-ai-key value="${esc(s.apiKey)}" autocomplete="off"></label>
<div class="agbtns"><button type="button" class="act" style="width:auto" data-ai-act="check">Check connection</button><button type="button" class="act" style="width:auto" data-ai-act="see">See what is sent</button></div>
<p class="note" data-ai-status role="status"></p><p class="note" data-ai-privacy>${esc(privacyNote(s.endpoint))}</p><pre class="agpre" data-ai-sent tabindex="0" hidden></pre>`;
}
