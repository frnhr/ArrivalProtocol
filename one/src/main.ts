import './ui/tokens.css';
import { debug, play } from './game/app';

const host = document.getElementById('app');
if (!host) throw new Error('index.html has no #app');
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __ap: debug });
play(host).catch((error: unknown) => {
  // Only the start can end up here: without WebGL there is no world to show. Say so instead of staying black.
  console.error(error);
  const note = document.createElement('p');
  note.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;margin:0;padding:24px;text-align:center';
  note.textContent = 'Arrival Protocol could not start. It needs a browser with WebGL turned on.';
  host.replaceChildren(note);
});
