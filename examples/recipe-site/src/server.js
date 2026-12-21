const http = require('node:http');
const { byId } = require('./recipes');
const { search } = require('./search');

function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/search') return send(res, search(url.searchParams.get('q')));
  const match = url.pathname.match(/^\/recipes\/(\d+)$/);
  if (match) return send(res, byId(match[1]));
  send(res, { error: 'not found' }, 404);
}

function send(res, body, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

module.exports = { handle };
if (require.main === module) http.createServer(handle).listen(3000);