const { handleApiOnly } = require('../server');

module.exports = async (req, res) => {
  return handleApiOnly(req, res);
};
