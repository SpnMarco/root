import { describe, expect, it } from 'vitest';
import { Player } from './harness';

describe('shell', () => {
  it('pipes, redirects, quotes and chains', async () => {
    const p = new Player();
    await p.type("echo 'one two' > a.txt && echo three >> a.txt");
    expect(await p.type('cat a.txt | grep -v one')).toBe('three\n');
    expect(await p.type('cat nope 2>/dev/null || echo "no $USER"')).toBe('no ghost\n');
    expect(await p.type("echo '$USER' \"\\$HOME\" ~/x")).toBe('$USER $HOME /home/ghost/x\n');
    expect(await p.type('false_cmd; echo $?')).toContain('127');
  });
  it('expands globs', async () => {
    const p = new Player();
    await p.type('touch b1 b2 c1');
    expect(await p.type('echo b* ~/loo? /etc/pass* z*')).toBe('b1 b2 /home/ghost/loot /etc/passwd z*\n');
    expect(await p.type('echo ../gho*/b?')).toBe('../ghost/b1 ../ghost/b2\n');
  });
  it('enforces permissions', async () => {
    const p = new Player();
    expect(await p.type('cat /etc/shadow')).toContain('Permission denied');
    expect(await p.type('echo x > /etc/passwd')).toContain('Permission denied');
    expect(await p.type('sudo cat /etc/shadow')).toContain('ghost:$6$');
    expect(await p.type('ls /root')).toContain('Permission denied');
    await p.type('sudo -i');
    expect(await p.type('whoami')).toBe('root\n');
    await p.type('exit');
    expect(await p.type('whoami')).toBe('ghost\n');
  });
  it('edits with sed and nano', async () => {
    const p = new Player();
    await p.type('echo "1,ann,F" > g; echo "2,bob,F" >> g');
    await p.type("sed -i '/^2/s/F$/A/' g");
    expect(await p.type('cat g')).toBe('1,ann,F\n2,bob,A\n');
    await p.type("sed -i '/ann/d' g");
    expect(await p.type('cat g')).toBe('2,bob,A\n');
    p.editor = (t) => t.replace('bob', 'eve');
    await p.type('nano g');
    expect(await p.type('cat g')).toBe('2,eve,A\n');
  });
  it('survives odd input', async () => {
    const p = new Player();
    for (const l of ['', '|', '&&', 'echo "x', 'cat <', 'constructor', '__proto__', 'alias __proto__=ls', 'cd constructor', 'grep "(" readme.txt', 'ls && ', 'ssh', 'nmap', 'nmap -p x 1.2.3.4', 'hydra', 'jobs show zz', 'sh', 'cp a', 'cp -r . ./x', 'mv . loot', 'rm -rf /', 'exploit', 'john', 'curl', 'scp a b', 'ssh @', 'head -n', 'chmod zz readme.txt', 'find -name', "sed 's/a' readme.txt"]) {
      await p.type(l);
    }
    expect(await p.type('echo ok')).toBe('ok\n');
  });
  it('stops a script that calls itself', async () => {
    const p = new Player();
    await p.type('echo "sh loop.sh" > loop.sh');
    expect(await p.type('sh loop.sh')).toContain('nesting');
    expect(await p.type('echo ok')).toBe('ok\n');
  });
  it('completes and suggests', async () => {
    const p = new Player();
    expect(p.sh.complete('whoa').options).toEqual(['whoami ']);
    expect(p.sh.complete('cat ~/rea').options).toEqual(['~/readme.txt']);
    expect(p.sh.complete('ls /usr/share/wordlists/c').options).toEqual(['/usr/share/wordlists/common.txt']);
    expect(p.sh.complete('jobs ac').options).toEqual(['accept ']);
    expect(await p.type('shh foo')).toContain('Did you mean');
  });
  it('gives every command help and a manual page', async () => {
    const p = new Player();
    const { COMMANDS } = await import('../src/commands');
    for (const c of COMMANDS) {
      expect(await p.type(`man ${c.name}`)).toContain('USAGE');
      expect(await p.type(`${c.name} --help`)).toContain('usage:');
    }
  });
});
