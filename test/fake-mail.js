'use strict';
// Testler için yerel, sahte e-posta hizmeti (Resend API'sinin yerine geçer). Gelen e-postaları sent dizisinde tutar.
const http = require('http');

async function startFakeMail(apiKey) {
  const fake = { sent: [], status: 200 };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const ok = req.method === 'POST' && req.headers.authorization === 'Bearer ' + apiKey;
    const status = ok ? fake.status : 401;
    if (status === 200) fake.sent.push(JSON.parse(raw));
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(status === 200 ? { id: 'x' } : { message: 'hata' }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  fake.endpoint = `http://127.0.0.1:${server.address().port}/emails`;
  fake.close = () => { server.closeAllConnections(); server.close(); };
  return fake;
}

module.exports = { startFakeMail };
