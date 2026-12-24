const fs = require('fs');
const API = 'https://api2.warera.io/trpc/';
const TOKEN = (process.env.WARERA_TOKEN || '').trim();
const TOP = 10, START = Date.now();
const wait = ms => new Promise(r => setTimeout(r, ms));
async function call(name, input) {
  const headers = { 'Content-Type': 'application/json' };
  if (TOKEN) headers['X-API-Key'] = TOKEN;
  for (let i = 0; i < 8; i++) {
    const r = await fetch(API + name, { method: 'POST', headers, body: JSON.stringify(input) });
    if (r.status === 429) { await wait(20000); continue; }
    if (!r.ok) throw new Error(name + ': HTTP ' + r.status);
    return (await r.json()).result.data;
  }
  throw new Error(name + ': rate limit');
}
function weekOf(t) {
  const d = new Date(new Date(t).getTime() + 3 * 3600e3);
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 1) % 7);
  return d.toISOString().slice(0, 10);
}
async function country(c) {
  const file = 'data/' + c._id + '.json';
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { weeks: {}, users: {} };
  const from = data.until || '', now = weekOf(Date.now()), fresh = { [now]: {} };
  let cursor;
  do {
    const d = await call('transaction.getPaginatedTransactions',
      { countryId: c._id, transactionType: 'donation', limit: 100, ...(cursor && { cursor }) });
    for (const t of d.items) {
      const w = weekOf(t.createdAt);
      if (w < from || t.sellerCountryId !== c._id || !t.buyerId) continue;
      const u = (fresh[w] ??= {})[t.buyerId] ??= [0, 0];
      u[0] = +(u[0] + (t.money || 0)).toFixed(3);
      u[1]++;
    }
    cursor = d.items.some(t => weekOf(t.createdAt) < from) ? null : d.nextCursor;
    await wait(300);
  } while (cursor);
  Object.assign(data.weeks, fresh);
  for (const week of Object.values(data.weeks))
    for (const id of Object.keys(week)) {
      if (data.users[id]) continue;
      try {
        const p = await call('user.getUserLite', { userId: id });
        data.users[id] = [p.username, p.avatarUrl || ''];
      } catch (e) { console.log(id, e.message); }
      await wait(300);
    }
  data.until = now;
  fs.writeFileSync(file, JSON.stringify(data));
}
async function main() {
  fs.mkdirSync('data', { recursive: true });
  const all = await call('country.getAllCountries', {});
  const size = c => c.rankings?.countryActivePopulation?.value || 0;
  const list = [...all].sort((a, b) => size(b) - size(a)).slice(0, TOP);
  const iraq = all.find(c => c.name === 'Iraq');
  if (iraq && !list.includes(iraq)) list.push(iraq);
  // المحفوظة أولاً لأن تحديثها سريع
  const has = c => fs.existsSync('data/' + c._id + '.json') ? 1 : 0;
  list.sort((a, b) => has(b) - has(a));
  for (const c of list) {
    if (!has(c) && Date.now() - START > 40 * 60e3) continue; // الباقي بالتشغيل الجاي
    console.log(c.name, size(c));
    try { await country(c); } catch (e) { console.log(c.name, e.message); process.exitCode = 1; }
  }
}
main().catch(e => { console.error(e.message); process.exit(1); });
