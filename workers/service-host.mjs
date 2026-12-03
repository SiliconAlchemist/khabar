import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';

const [stop, done, command, ...args] = process.argv.slice(2);
const proc = spawn(command,args,{stdio:'inherit',windowsHide:true});
const poll = setInterval(() => { if (existsSync(stop)) proc.kill(); },250);
proc.once('error',error => { console.error(error.message); finish(1); });
proc.once('exit',code => finish(code ?? 0));

function finish(code) {
  clearInterval(poll);
  writeFileSync(done,String(code));
  process.exitCode = code;
}
