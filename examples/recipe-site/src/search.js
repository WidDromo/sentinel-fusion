const { all } = require('./recipes');

function search(query, { maxMinutes } = {}) {
  const q = String(query || '').toLowerCase();
  return all().filter(r =>
    (r.title.toLowerCase().includes(q) || r.tags.includes(q)) &&
    (!maxMinutes || r.minutes <= maxMinutes));
}

module.exports = { search };