/** The wordlist every player starts with. Weak passwords in the world are drawn from it. */
export const COMMON_PASSWORDS = `123456 password qwerty letmein admin welcome monkey dragon abc123 football iloveyou master
sunshine shadow princess baseball trustno1 superman batman whatever hunter2 flower cheese coffee banana
computer internet summer winter spring autumn secret changeme passw0rd test1234 login starwars freedom
killer pepper ginger cookie chocolate butterfly rainbow unicorn tigger jordan23 liverpool arsenal
purple orange silver golden diamond thunder lightning phoenix mustang corvette yankees rangers soccer
hockey tennis guitar piano matrix zaq12wsx qwerty123 1q2w3e4r asdfgh zxcvbn 111111 654321 987654321
hello123 welcome1 office printer backup`.split(/\s+/);

const STEMS = ['bella', 'rocky', 'luna', 'max', 'charlie', 'daisy', 'simba', 'oscar', 'milo', 'coco', 'rex', 'nala',
  'berlin', 'london', 'madrid', 'oslo', 'vienna', 'lisbon', 'marina', 'stefan', 'karen', 'helena', 'viktor', 'sophie'];
const SUFFIXES = ['1984', '1987', '1990', '1993', '1996', '2001', '2004', '2012', '2020', '2028', '2029', '2030', '99', '777', '!', '_x'];

/** "Pet name + year" passwords: only in the wordlist sold on the market. */
export const BREACH_PASSWORDS = STEMS.flatMap((s) => SUFFIXES.map((x) => s + x));

export const FIRST_NAMES = ['mira', 'tomas', 'elena', 'jonas', 'priya', 'marcus', 'ingrid', 'diego', 'hana', 'oliver', 'nadia', 'felix', 'rosa', 'kenji', 'alice', 'pavel'];
export const LAST_NAMES = ['holt', 'vargas', 'lindqvist', 'okafor', 'brandt', 'sato', 'moreau', 'keller', 'novak', 'reyes', 'fischer', 'doyle', 'ibarra', 'wren'];

export const COMPANIES: { name: string; industry: string }[] = [
  { name: 'Brightwater Dental', industry: 'healthcare' }, { name: 'Northgate Logistics', industry: 'logistics' },
  { name: 'Fenwick Rowe', industry: 'legal' }, { name: 'Saltmarsh Foods', industry: 'food' },
  { name: 'Kingsley College', industry: 'education' }, { name: 'Orbit Travel', industry: 'travel' },
  { name: 'Copperline Realty', industry: 'real estate' }, { name: 'Veld Analytics', industry: 'data' },
  { name: 'Hollis Motors', industry: 'automotive' }, { name: 'Tarn Insurance', industry: 'insurance' },
  { name: 'Juniper Clinic', industry: 'healthcare' }, { name: 'Pallas Printing', industry: 'printing' },
  { name: 'Redfern Studios', industry: 'media' }, { name: 'Ostrander Labs', industry: 'research' },
  { name: 'Mossgate Academy', industry: 'education' }, { name: 'Quillon Finance', industry: 'finance' },
];
