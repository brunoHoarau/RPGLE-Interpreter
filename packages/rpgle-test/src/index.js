const { Program } = require('./program');
const matchers = require('./matchers');

const rpg = {
  // Charge un programme RPGLE ; le chemin est résolu par rapport à process.cwd()
  load(file, options = {}) {
    return new Program(file, options);
  },
};

module.exports = { rpg, matchers };
