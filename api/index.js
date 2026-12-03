const { handleApiOnly } = require('../lib/app');

module.exports = async (req, res) => {
  return handleApiOnly(req, res);
};
