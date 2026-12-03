const { handleApiOnly } = require('../lib/router');

module.exports = async (req, res) => {
  return handleApiOnly(req, res);
};
