#!/usr/bin/env node
// Manage conceptos/concepts.json from the terminal (for you or an agent).
// Run with no arguments for help.
import { load, save, validate, slug, loadPending, savePending, COLORS } from './lib.mjs';

const HELP = `
Usage: node conceptos/concepts.mjs <command> [options]

  list                         List categories and concepts
  check                        Validate concepts.json (ids, categories, doodles…)
  add --term T --category C --short S --definition D
      [--ask A] [--aliases "a, b"] [--doodle file.svg] [--id slug]
                               Add a concept (id is derived from the term if omitted)
  remove <id>                  Remove a concept
  category --id ID --name N --blurb B --color ${COLORS.join('|')}
                               Add a category

  pending                      Show proposals sent from the site
  accept <n> --category C --short S [--definition D] [--term T] [--ask A] [--aliases "…"]
                               Publish proposal n (fill in what is missing) and drop it from the inbox
  reject <n>                   Discard proposal n

Concept text (term, short, definition, ask) is shown on the site, so write it in Spanish.
`;

function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) opt[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
    else pos.push(argv[i]);
  }
  return { pos, opt };
}
const die = (m) => { console.error('✗ ' + m); process.exit(1); };
const aliases = (s) => (typeof s === 'string' ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined);
const today = () => new Date().toISOString().slice(0, 10);

function build(o) {
  const c = {
    id: o.id || slug(o.term || ''),
    term: o.term, category: o.category, aliases: aliases(o.aliases),
    short: o.short, definition: o.definition, ask: o.ask, doodle: o.doodle, added: today(),
  };
  for (const k of Object.keys(c)) if (c[k] === undefined || c[k] === true || c[k] === '') delete c[k];
  return c;
}

async function addConcept(c) {
  const data = await load();
  if (data.concepts.some((x) => x.id === c.id)) die(`a concept with id "${c.id}" already exists`);
  data.concepts.push(c);
  await save(data); // validates; throws before writing if anything is wrong
  console.log(`✓ added "${c.term}" (${c.id}) to ${c.category}`);
}

const { pos: [cmd, arg], opt } = parse(process.argv.slice(2));
try {
  switch (cmd) {
    case 'list': {
      const d = await load();
      for (const cat of d.categories) {
        const items = d.concepts.filter((c) => c.category === cat.id);
        console.log(`\n${cat.name} [${cat.id}] · ${items.length}`);
        for (const c of items) console.log(`  ${c.id.padEnd(26)} ${c.term}${c.doodle ? '  ✎' : ''}`);
      }
      break;
    }
    case 'check': {
      const errs = await validate(await load());
      if (errs.length) die('problems:\n  - ' + errs.join('\n  - '));
      console.log('✓ concepts.json is valid');
      break;
    }
    case 'add': await addConcept(build(opt)); break;
    case 'remove': {
      const d = await load(); const i = d.concepts.findIndex((c) => c.id === arg);
      if (i < 0) die(`no concept "${arg}"`);
      const [c] = d.concepts.splice(i, 1); await save(d);
      console.log(`✓ removed "${c.term}"${c.doodle ? ` (doodles/${c.doodle} is still there)` : ''}`);
      break;
    }
    case 'category': {
      const d = await load();
      d.categories.push({ id: opt.id || slug(opt.name || ''), name: opt.name, blurb: opt.blurb || '', color: opt.color });
      await save(d); console.log(`✓ added category "${opt.name}"`);
      break;
    }
    case 'pending': {
      const list = await loadPending();
      if (!list.length) { console.log('Inbox is empty.'); break; }
      for (const p of list) {
        console.log(`\n#${p.n}  "${p.term}"  ${p.category ? `[${p.category}]` : '[no category]'}  ${p.name ? 'from ' + p.name + ' · ' : ''}${p.received.slice(0, 10)}`);
        if (p.definition) console.log('    ' + p.definition);
      }
      break;
    }
    case 'accept': {
      const list = await loadPending(); const p = list.find((x) => x.n === Number(arg));
      if (!p) die(`no proposal #${arg}`);
      const given = Object.fromEntries(Object.entries(opt).filter(([, v]) => v !== true));
      await addConcept(build({ term: p.term, definition: p.definition, category: p.category, ...given }));
      await savePending(list.filter((x) => x !== p));
      break;
    }
    case 'reject': {
      const list = await loadPending(); const p = list.find((x) => x.n === Number(arg));
      if (!p) die(`no proposal #${arg}`);
      await savePending(list.filter((x) => x !== p)); console.log(`✓ discarded "${p.term}"`);
      break;
    }
    default: console.log(HELP);
  }
} catch (e) { die(e.message); }
