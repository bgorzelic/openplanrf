// Entry point: settle whose storage this is, pick up the open project from it, and only then load the app, which reads both as it starts.
import { openSpace, watchAccount, localStore, sessionStore } from './space.js';
import { bootProject, openFailure, openFromLink } from './projects.js';
import { initTheme } from './theme.js';

const $ = (id) => document.getElementById(id);
function gate(title, text, label, go) {
  $('gate-title').textContent = title; $('gate-text').textContent = text;
  const b = $('gate-go'); b.textContent = label; b.onclick = go; $('gate').hidden = false; document.querySelectorAll('body>:not(#gate)').forEach((n) => { n.inert = true; }); b.focus();
}
const signIn = () => location.assign(`/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`), again = () => location.reload();
const signedOut = () => gate('You are signed out', 'Your projects are still saved in this browser. Sign in to open them.', 'Sign in', signIn);

openSpace().then(async (me) => {
  if (me.state === 'signed-out') return signedOut();
  if (me.state === 'unknown') return gate('Could not check who is signed in', 'No saved projects were opened, because this page cannot tell whose they are. Check the connection and try again.', 'Try again', again);
  if (me.user) for (const id of ['acct', 'pacct']) { const name = $(`${id}-name`); if (name) { name.textContent = me.user; $(id).hidden = false; } }
  watchAccount((now) => {
    if (now.state === 'signed-out') return signedOut();
    if (now.state === 'back') return again();
    if (now.state === 'unknown') return gate('Could not check who is signed in', 'This page has stopped saving. Everything saved up to now is kept for your account. It opens again by itself when the connection is back.', 'Try again', again);
    return gate('A different account is signed in', 'This page was opened by another account and has stopped saving. Everything saved up to now is kept for that account.', 'Open my projects', again);
  });
  // Once only: the address is cleaned up, so a reload or All projects does not open the linked site again. Without storage the project list opens instead.
  try { if (openFromLink(localStore(), window.__BASE_MODEL__, location.hash, sessionStore())) history.replaceState(null, '', location.pathname + location.search); } catch (e) { console.error(e); }
  Object.assign(window, bootProject(localStore(), window.__BASE_MODEL__, sessionStore())); initTheme();
  // The project list does not depend on the workspace: without 3D graphics, or with a project that cannot be drawn, it still opens and says what happened.
  let app = null, failed = null;
  try { app = await import('./app.js'); } catch (e) { console.error(e); failed = openFailure(e, window.__PROJECT__); }
  const { initProjects } = await import('./projects-ui.js');
  initProjects({ baseModel: window.__BASE_MODEL__, current: failed ? null : window.__PROJECT__, failed, mayLeave: app?.mayLeave });
});
