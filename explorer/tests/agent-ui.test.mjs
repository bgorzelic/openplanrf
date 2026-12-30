import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const template = await readFile(new URL('../template.html', import.meta.url), 'utf8');
const panel = await readFile(new URL('../src/agent-panel.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const ref = await readFile(new URL('../src/reference-ui.js', import.meta.url), 'utf8');

test('Ask is the one AI entry in the rail, with a real chat log and a labelled input', () => {
  assert.match(template, /data-t="agent"[^>]*title="Ask/);
  assert.match(template, /<section class="pane" data-t="agent" id="pane-agent"/);
  assert.match(template, /id="aglog"[^>]*role="log"[^>]*aria-live="polite"/);
  assert.match(template, /<label class="aglab" for="agin">Ask or request a change<\/label>/);
  assert.match(template, /<textarea id="agin"/);
  assert.doesNotMatch(template, /data-t="ai"|Design Agent|>Assistant</, 'the two earlier chats are gone');
});

test('feedback is local, exportable and never implied to be uploaded', () => {
  assert.match(template, /id="agfeedback"/);
  assert.match(template, /id="agfbexport"/);
  assert.match(template, /Stored in this browser\. Nothing is sent unless you export it/);
  assert.match(panel, /FEEDBACK_KEY|openplan\.agent\.feedback/);
  assert.match(panel, /openplan-wlan\/feedback-export/);
});

test('a model is asked only after the planner had its turn, and a remote one only after the person confirms', () => {
  assert.match(panel, /if \(!planned && settings\.model && !LOCAL\.includes\(local\.intent\)\)/);
  assert.match(panel, /confirmed === settings\.endpoint\) return sendToModel/);
  assert.equal((panel.match(/streamChat\(\{/g) || []).length, 1);
  assert.doesNotMatch(panel, /fetch\(/); // only assistant.js may touch the network
});

test('the agent proposes actions; the workspace applies them, including self-heal', () => {
  assert.match(app, /initAgent\(/);
  assert.match(app, /case 'preview-placement'/);
  assert.match(app, /case 'repair-model'/);
  assert.match(app, /repairModel\(model, fix\)/);
  assert.match(app, /case 'withdraw-calibration'/);
  assert.match(app, /agentApi/);
  for (const t of ['fix-room', 'fix-check', 'add-ap', 'show-changes']) assert.match(app, new RegExp(`case '${t}'`));
  assert.doesNotMatch(panel, /commit\(/, 'the panel cannot change the design itself');
});

test('the Reference pane is searchable and grouped, and the rail exposes it', () => {
  assert.match(template, /data-t="ref"[^>]*title="Reference/);
  assert.match(template, /id="pane-ref"/);
  assert.match(template, /id="refq"[^>]*type="search"/);
  assert.match(template, /id="refg"/);
  assert.match(ref, /KNOB_GROUPS/);
  assert.match(ref, /knobsByGroup/);
});

test('a hidden agent pane stays hidden: the flex layout does not beat [hidden]', () => {
  assert.match(template, /#pane-agent\[hidden\]\{display:none\}/);
  assert.match(template, /#pane-agent\{display:flex/);
});

test('the agent pane is not a scripted demo: no timers, no canned network call', () => {
  assert.doesNotMatch(panel, /setInterval/);
  assert.doesNotMatch(panel, /XMLHttpRequest/);
  assert.doesNotMatch(panel, /apiKey.*localStorage|localStorage.*apiKey/i);
});
