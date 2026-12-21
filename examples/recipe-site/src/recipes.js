// Fictional demo project.
const recipes = [
  { id: 1, title: 'Tomato soup', minutes: 30, tags: ['vegetarian', 'soup'] },
  { id: 2, title: 'Pumpkin bread', minutes: 75, tags: ['baking'] },
  { id: 3, title: 'Sunflower seed pesto', minutes: 15, tags: ['vegetarian', 'quick'] }
];

function all() { return recipes; }
function byId(id) { return recipes.find(r => r.id === Number(id)) || null; }

module.exports = { all, byId };