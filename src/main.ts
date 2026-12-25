import './ui/tokens.css';
import { debug, play } from './game/app';

const host = document.getElementById('app');
if (!host) throw new Error('index.html has no #app');
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __ap: debug });
void play(host);
