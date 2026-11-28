'use strict';
// Hook actif par défaut : garde un journal JSONL de tous les cadeaux (comptabilité / stats) dans data/gifts.jsonl
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'data', 'gifts.jsonl');
module.exports = {
  name: 'log-gifts',
  onAction(a) {
    if (a.kind !== 'gift') return;
    fs.appendFile(file, JSON.stringify({ at: new Date().toISOString(), user: a.user.name, gift: a.gift.name, diamonds: a.gift.diamonds, count: a.count, total: a.total }) + '\n', () => {});
  },
};
