// Admin commands, run inside the container:  papery user add <name>
// There's no sign-up page on purpose: whoever runs the server decides who gets an account.
import readline from 'node:readline';
import { readConfig } from './config.js';
import { Users, MIN_PASSWORD } from './auth.js';
import { Store } from './store.js';

const HELP = `Papery admin

  papery user add <name>        create an account (asks for a password)
  papery user passwd <name>     set a new password, signs the user out everywhere
  papery user list              show accounts and whether 2FA is on
  papery user delete <name>     delete the account AND all its notebooks
  papery user 2fa-reset <name>  turn 2FA off (lost phone and recovery codes)

Add --password-stdin to read the password from stdin instead of asking,
and --yes to delete without the confirmation question.`;

// Hidden prompt: the typed password is not echoed.
function ask(question, hidden = true) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = s => { if (s.startsWith(question)) process.stdout.write(question); };
    rl.question(question, answer => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

async function readStdin() {
  let s = '';
  for await (const c of process.stdin) s += c;
  return s.replace(/\r?\n$/, '');
}

async function newPassword(fromStdin) {
  if (fromStdin) return readStdin();
  if (!process.stdin.isTTY) throw new Error('no terminal to ask for a password: use "docker compose exec" (with a TTY) or --password-stdin');
  const a = await ask(`Password (at least ${MIN_PASSWORD} characters): `);
  if ((await ask('Repeat password: ')) !== a) throw new Error("passwords don't match");
  return a;
}

export async function run(argv, env = process.env) {
  const stdin = argv.includes('--password-stdin'), yes = argv.includes('--yes');
  const args = argv.filter(a => a !== '--password-stdin' && a !== '--yes');
  const [scope, cmd, name] = args;
  const config = readConfig(env);
  const users = new Users(config.data);

  if (scope !== 'user' || !cmd) return console.log(HELP);
  const need = () => { if (!name) throw new Error(`usage: papery user ${cmd} <name>`); };

  switch (cmd) {
    case 'add':
      need();
      await users.add(name, await newPassword(stdin));
      console.log(`Created ${name}. Log in at your Papery address.`);
      break;
    case 'passwd':
      need();
      if (!(await users.get(name))) throw new Error(`no user ${name}`);
      await users.setPassword(name, await newPassword(stdin));
      console.log(`Password changed for ${name}; all their sessions were signed out.`);
      break;
    case 'list': {
      const all = await users.all();
      if (!all.length) console.log('No accounts yet.');
      for (const u of all) console.log(`${u.name.padEnd(20)} 2FA ${u.totp?.on ? 'on ' : 'off'}  created ${u.created.slice(0, 10)}`);
      break;
    }
    case 'delete': {
      need();
      if (!(await users.get(name))) throw new Error(`no user ${name}`);
      if (!yes) {
        if (!process.stdin.isTTY) throw new Error('add --yes to delete without a terminal');
        if ((await ask(`Delete ${name} and all their notebooks? Type the name to confirm: `, false)) !== name) return console.log('Nothing deleted.');
      }
      // Notebooks first: if that fails, the account still exists and the command can simply be run again.
      const store = new Store(config.data);
      await store.removeUser(name);
      store.close();
      await users.remove(name);
      console.log(`Deleted ${name}.`);
      break;
    }
    case '2fa-reset':
      need();
      await users.disableTotp(name);
      console.log(`2FA is off for ${name}. They can turn it on again in Settings.`);
      break;
    default:
      console.log(HELP);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run(process.argv.slice(2)).catch(e => { console.error(`papery: ${e.message}`); process.exit(1); });
}
