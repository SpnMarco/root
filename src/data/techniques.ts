/** Knowledge is earned by doing. Each entry is added to `notes` the first time you pull it off. */
export const TECHNIQUES: Record<string, { title: string; text: string }> = {
  scan: { title: 'Port scanning', text: 'nmap lists open ports. Add -sV for versions. -T1 and -T2 are slower but much quieter than -T4.' },
  web: { title: 'Web recon', text: 'curl a site before touching it. Staff pages give usernames, robots.txt lists what they would rather hide.' },
  brute: { title: 'Password guessing', text: 'hydra tries a wordlist against a live login. Every miss is logged and raises the alert level.' },
  crack: { title: 'Hash cracking', text: 'john cracks /etc/shadow hashes offline on your own rig. No noise, so use the big lists here.' },
  exploit: { title: 'Service exploits', text: 'Match a version from nmap -sV with searchsploit, then run exploit <id> <target>.' },
  key: { title: 'SSH keys', text: 'A private key in ~/.ssh opens any account that lists it in authorized_keys. No password needed.' },
  root: { title: 'Privilege escalation', text: 'Check sudo -l, /etc/crontab, config files, .bash_history and the kernel version (uname -a).' },
  pivot: { title: 'Pivoting', text: 'Internal 10.x machines only answer from inside the same network. Check /etc/hosts, then ssh from the host you hold.' },
  clean: { title: 'Log cleaning', text: "As root: sed -i '/1.2.3.4/d' /var/log/auth.log removes lines with that IP. Deleting the whole log looks suspicious." },
  escape: { title: 'Slipping a trace', text: 'A trace dies when you drop every connection to the host. Let the alert cool before going back.' },
};
