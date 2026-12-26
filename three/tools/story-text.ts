// Writes src/story/text.md, all prose in the order it is met: npx tsx three/tools/story-text.ts
import { writeFileSync } from 'node:fs';
import { sim } from '../src/sim/index';
import { BEATS } from '../src/story/contracts';
import { ELSEWHERE, LETTERS, REMARKS } from '../src/story/mail';
import { generate } from '../src/story/generated';
import { using } from '../src/sim/make';
const out: string[] = ['# All text, in the order it is met', '', 'Made from the source files. Change it there: `contracts.ts`, `mail.ts`, `world.ts`, `generated.ts`.', ''];
const w = sim.create(1, 'o'); using(w); w.mail = [];
const mail = (id: string, note = ''): void => { w.mail = []; LETTERS[id]!(w); const m = w.mail[0]!; out.push(`**Mail. ${m.from}: ${m.subject}**${note} (${m.text.split(/\s+/).length} words)`, '', m.text, ''); if (m.replies) out.push(...m.replies.map((r) => `- answer: ${r.text}`), ''); };
const news = (f: (() => unknown) | undefined): void => { w.flags = {}; f?.(); for (const k of Object.keys(w.flags)) if (k.startsWith('due:news|')) out.push(`News: ${k.slice(9)}`, ''); };
const AFTER: Record<string, string[]> = { c1: ['mail-passed'], c2: ['mail-relays', 'mail-wren', 'mail-debt', 'mail-clear', 'mail-trail', 'mail-copy', 'mail-located', 'mail-woke'], c3: ['mail-manifest', 'sleep-answered-r0', 'sleep-answered-r1', 'sleep-answered-r2', 'mail-tools'], c4: ['mail-seven'], c5: ['mail-2b'], c6: ['mail-chen', 'chen-answered-r0', 'chen-answered-r1', 'chen-answered-r2'], c7: ['mail-kite', 'kite-answered-r0', 'kite-answered-r1', 'kite-answered-r2', 'odessa-calls'], c8: ['mail-odessa-saved', 'finn-answered-r0', 'finn-answered-r1', 'finn-answered-r2', 'authority', 'mail-wren-move'], c9: ['mail-boat', 'mail-wren-2'], c10: ['mail-register'], c11: [] };
out.push('## The desk', ''); mail('first');
for (const [id, b] of Object.entries(BEATS)) { out.push(`## ${id.slice(1)}. ${b.title}`, '', `From ${b.from}, ${b.pay}`, '', b.brief, '', ...b.words.map((x) => `- [ ] ${x}`), ''); news(() => b.done?.(w)); if (b.failed) { out.push('If it fails:', ''); news(() => b.failed!(w)); } for (const m of AFTER[id]!) mail(m); }
const left = Object.keys(LETTERS).filter((k) => k !== 'first' && !Object.values(AFTER).flat().includes(k)); if (left.length) throw new Error(left.join());
const f = sim.create(1, 'o'); out.push('## The machines', '');
for (const m of f.machines) { out.push(`### ${m.name}`, '', `${m.notice}`, ''); for (const d of m.folders) for (const x of d.files) if (x.text) out.push(`- \`${d.name}/${x.name}\` (${[x.by, x.date].filter(Boolean).join(', ')}): ${x.text.replace(/\n/g, ' / ')}`); else if (x.lines) out.push(`- \`${d.name}/${x.name}\`: ${x.lines.map((l) => `${l.key}: ${l.value}`).join(' / ')}`); out.push(''); }
out.push('## News that comes by itself', '', ...ELSEWHERE.map((x) => `- ${x}`), ...Object.values(REMARKS).map((f) => `- ${f('GANNET')}`), ''); out.push('## Work between', ''); using(f); f.rating = 60; const seen = new Set<string>();
for (let i = 0; i < 3000; i++) { f.contracts = []; const c = generate(f); if (!c) continue; const k = c.title.replace(/[A-Z0-9 -]{4,}$/, ''); if (seen.has(k)) continue; seen.add(k); const x = f.machines.find((m) => m.id === c.places[0])!.folders.flatMap((d) => d.files).find((y) => c.wants.some((q) => 'file' in q && q.file === y.name)) ?? c.gives?.files?.[0]; out.push(`**${c.title}** (${c.from}, ${c.pay}) ${c.brief.replace(/\n/g, ' ')}${x?.text ? ` File: ${x.text}` : ''}`, ''); }
out.push('## The store', '', ...sim.store(f).map((i) => `- ${i.name}: ${i.what}. ${i.price}`), '');
writeFileSync(new URL('../src/story/text.md', import.meta.url), out.join('\n'));
