// One pure policy for Node and the standalone review page. All input is hypothetical.
export function reviewAws(input) {
  const lines = [
    ['hourly', 'Compute and variable usage', 'INR per running hour, up to 4 decimals'],
    ['existing', 'Existing AWS usage', 'All projects outside this new estimate'],
    ['atlas', 'Atlas', 'Monthly service, storage and usage'],
    ['disk', 'Disk and retained images', 'Include resources kept when stopped'],
    ['names', 'Domain, DNS and TLS', 'Include full purchases or renewals due'],
    ['network', 'Private delivery and network', 'Include fixed endpoint and transfer costs'],
    ['operations', 'Logs, alerts and backups', 'Include retention and recovery storage'],
    ['other', 'Tax, FX buffer and other charges', 'Include all remaining charges once']
  ];
  const regions = {
    'ap-southeast-2': 'Comparison only. Sydney matches the reported AWS project. Mumbai remains preferred. Keep Atlas disconnected.',
    'ap-south-1': 'Mumbai is preferred and matches Atlas. The AWS project reports Sydney. Verify Mumbai eligibility without upgrading. Keep the plan change on hold.'
  };
  const questions = [
    ['A1', 'Region and permissions', 'Confirm the project region, plan and service permissions in AWS Settings. Record the owner-only role and eligible instance type.'],
    ['A2', 'Cost and billing', 'Get a dated quote for this region. Include both providers, retention and taxes. Confirm plan expiry, credit coverage and the budget alert owner.'],
    ['A3', 'Two private HTTPS names', 'Confirm control of the parent domain, private DNS for both names, trust chain, renewal owner and revocation plan.'],
    ['A4', 'Owner access and shutdown', 'Document the tester identity, private path on TCP 443, session termination, stop procedure and proof of denied access after revocation.'],
    ['A5', 'Operators and dates', 'Name the operator, billing and revocation owners privately. Set start, stop and teardown times. Provisioning needs a separate decision.'],
    ['A6', 'Paired site delivery', 'Identify independent current and prior builds. Plan private transfer, integrity checks, a hosted switch and rollback of both sites together.']
  ];
  const keys = lines.map(([key]) => key);
  function requireShape(ok) {
    if (!ok) throw new Error('Invalid worksheet input');
  }
  function objectWith(value, expected) {
    requireShape(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
    requireShape(Reflect.ownKeys(value).length === expected.length && expected.every(k => Object.hasOwn(value, k)));
  }
  const blank = () => Object.fromEntries(keys.map(key => [key, '']));
  if (input === undefined) input = {region: 'ap-south-1', amounts: blank(), notes: []};
  objectWith(input, ['region', 'amounts', 'notes']);
  const {region, amounts, notes} = input;
  requireShape(typeof region === 'string' && Object.hasOwn(regions, region));
  objectWith(amounts, keys);
  requireShape(Array.isArray(notes) && notes.length <= questions.length && new Set(notes).size === notes.length);
  for (const code of notes) requireShape(questions.some(([id]) => id === code));

  // Money is integer paise. Hourly input is in ten-thousandths of a rupee.
  let fixed = 0;
  let rate = null;
  const missing = [];
  const invalid = [];
  for (const key of keys) {
    const raw = amounts[key];
    requireShape(typeof raw === 'string');
    if (!raw) { missing.push(key); continue; }
    const hourly = key === 'hourly';
    const digits = hourly ? 4 : 2;
    const pattern = hourly ? /^(0|[1-9][0-9]{0,6})(?:\.([0-9]{1,4}))?$/ :
      /^(0|[1-9][0-9]{0,6})(?:\.([0-9]{1,2}))?$/;
    const match = raw.length <= 12 && pattern.exec(raw);
    if (!match) { invalid.push(key); continue; }
    const units = Number(match[1] + (match[2] || '').padEnd(digits, '0'));
    if (hourly) rate = units;
    else fixed += units;
  }
  const ceiling = 250000;
  const scenarios = [4, 24, 744].map(hours => {
    const known = fixed + Math.ceil(((rate ?? 0) * hours) / 100);
    const total = invalid.length || missing.length ? null : known;
    const difference = total === null ? null : ceiling - total;
    const status = known > ceiling ? 'OVER' : invalid.length ? 'INVALID' :
      missing.length ? 'UNKNOWN' : known === ceiling ? 'AT LIMIT' : 'BELOW LIMIT';
    return {hours, known, total, difference, status};
  });
  const pending = questions.filter(([id]) => !notes.includes(id)).map(([id]) => id);
  let next = pending.length ? questions.find(([id]) => id === pending[0])[2] :
    'Review the evidence privately with the owner. All six cloud checks remain unverified.';
  if (region === 'ap-south-1') next = regions[region];
  if (invalid.length) next = 'Fix the highlighted amounts. Use digits and a decimal point only.';
  else if (scenarios[1].status === 'OVER') next = 'The 24-hour estimate already exceeds the ceiling. Revise scope and get another quote.';
  else if (missing.length && !pending.includes('A1')) next = 'Complete the missing monthly amounts. Enter 0 only for confirmed zero cost.';
  return {
    region, regionAdvice: regions[region], lines, questions, pending, next,
    missing, invalid, scenarios, ceiling, blankAmounts: blank(),
    decision: {release: 'HOLD', approvedInr: 0, canProvision: false, deploymentRegion: null,
      backend: 'off', atlas: 'disconnected', health: 502, hostedEvidenceVerified: false}
  };
}
