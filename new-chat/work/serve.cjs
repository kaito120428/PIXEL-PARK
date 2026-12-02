const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const pagePath = path.join(__dirname, '..', 'outputs', 'index.html');
const outputDir = path.join(__dirname, '..', 'outputs');
const dbPath = path.join(__dirname, 'accounts.json');
const sessions = new Map();
if (!fs.existsSync(dbPath)) fs.writeFileSync(dbPath, JSON.stringify({ accounts: [] }, null, 2));
const readDb = () => JSON.parse(fs.readFileSync(dbPath, 'utf8'));
const writeDb = db => {
  const temp = dbPath + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, dbPath);
};
const cleanAccount = a => ({ code: a.code, name: a.name, friends: a.friends, records: a.records });
const sendJson = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};
async function bodyJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 12000) throw new Error('Request too large');
  }
  return body ? JSON.parse(body) : {};
}
async function handleApi(req, res, url) {
  try {
    const db = readDb();
    const body = ['POST', 'PUT'].includes(req.method) ? await bodyJson(req) : {};
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const account = sessions.has(token) ? db.accounts.find(a => a.code === sessions.get(token)) : null;
    if (req.method === 'POST' && url.pathname === '/api/register') {
      const name = String(body.name || '').normalize('NFKC').trim();
      const nameKey = name.toLocaleLowerCase('ja');
      const password = String(body.password || '');
      if (name.length < 2 || name.length > 20) return sendJson(res, 400, { error: '名前は2〜20文字にしてください。' });
      if (password.length < 8) return sendJson(res, 400, { error: 'パスワードは8文字以上にしてください。' });
      if (db.accounts.some(a => a.nameKey === nameKey)) return sendJson(res, 409, { error: 'その名前はすでに使われています。' });
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = (await scrypt(password, salt, 64)).toString('hex');
      let code;
      do { code = crypto.randomBytes(6).toString('hex').toUpperCase(); } while (db.accounts.some(a => a.code === code));
      const created = { code, name, nameKey, salt, hash, friends: [], records: {}, activity: null, activityAt: 0 };
      db.accounts.push(created);
      writeDb(db);
      const newToken = crypto.randomBytes(32).toString('hex');
      sessions.set(newToken, code);
      return sendJson(res, 201, { token: newToken, account: cleanAccount(created) });
    }
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const nameKey = String(body.name || '').normalize('NFKC').trim().toLocaleLowerCase('ja');
      const account = db.accounts.find(a => a.nameKey === nameKey);
      if (!account) return sendJson(res, 401, { error: '名前かパスワードを確認してください。' });
      const attempted = await scrypt(String(body.password || ''), account.salt, 64);
      if (!crypto.timingSafeEqual(attempted, Buffer.from(account.hash, 'hex'))) return sendJson(res, 401, { error: '名前かパスワードを確認してください。' });
      const newToken = crypto.randomBytes(32).toString('hex');
      sessions.set(newToken, account.code);
      return sendJson(res, 200, { token: newToken, account: cleanAccount(account) });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      sessions.delete(token);
      if (account) { account.activity = null; account.activityAt = 0; writeDb(db); }
      return sendJson(res, 200, { ok: true });
    }
    if (!account) return sendJson(res, 401, { error: 'ログインしてください。' });
    if (req.method === 'GET' && url.pathname === '/api/me') return sendJson(res, 200, { account: cleanAccount(account) });
    if (req.method === 'POST' && url.pathname === '/api/friends') {
      const code = String(body.code || '').trim().toUpperCase();
      const friend = db.accounts.find(a => a.code === code);
      if (!friend) return sendJson(res, 404, { error: 'フレンドコードが見つかりません。' });
      if (friend.code === account.code) return sendJson(res, 400, { error: '自分は追加できません。' });
      if (!account.friends.includes(friend.code)) account.friends.push(friend.code);
      if (!friend.friends.includes(account.code)) friend.friends.push(account.code);
      writeDb(db);
      return sendJson(res, 200, { account: cleanAccount(account) });
    }
    if (req.method === 'GET' && url.pathname === '/api/friends') {
      const friends = account.friends.map(code => db.accounts.find(a => a.code === code)).filter(Boolean).map(a => ({
        code: a.code, name: a.name, records: a.records,
        online: Date.now() - a.activityAt < 25000,
        activity: Date.now() - a.activityAt < 25000 ? a.activity : null
      }));
      return sendJson(res, 200, { friends });
    }
    if (req.method === 'POST' && url.pathname === '/api/records') {
      const allowed = ['score2048', 'reactMs', 'ticWins', 'fourWins', 'rpsWins', 'rpsStreak', 'timerMs', 'timerWins', 'pokerChips', 'daifugoWins', 'werewolfWins', 'werewolfTasks', 'reactionCpuWins'];
      for (const key of allowed) {
        const value = Number(body.records?.[key]);
        if (!Number.isFinite(value) || value < 0) continue;
        const old = account.records[key];
        const better = ['reactMs', 'timerMs'].includes(key) ? old == null || value < old : value > Number(old || 0);
        if (better) account.records[key] = value;
      }
      writeDb(db);
      return sendJson(res, 200, { records: account.records });
    }
    if (req.method === 'POST' && url.pathname === '/api/activity') {
      if (!body.activity || !body.activity.game) { account.activity = null; account.activityAt = 0; }
      else { account.activity = { game: String(body.activity.game).slice(0, 30), passphrase: String(body.activity.passphrase || '').slice(0, 24) }; account.activityAt = Date.now(); }
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    return sendJson(res, 400, { error: 'リクエストを処理できませんでした。' });
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return handleApi(request, response, url);
  if (request.method !== 'GET') {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }
  let requestedPath = pagePath;
  if (url.pathname === '/' || url.pathname === '/index.html') requestedPath = pagePath;
  else {
    const name = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const candidate = path.resolve(outputDir, name);
    if (!candidate.startsWith(outputDir + path.sep) || path.extname(candidate).toLowerCase() !== '.html') {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    if (!fs.existsSync(candidate)) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    requestedPath = candidate;
  }
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin'
  });
  response.end(fs.readFileSync(requestedPath));
});

server.listen(3001, '0.0.0.0', () => {
  process.stdout.write('PIXEL PARK server listening on http://0.0.0.0:3001\n');
});
