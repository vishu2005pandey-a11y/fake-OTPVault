const http = require('http');
const os = require('os');
const handleRequest = require('./lib/router');

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3000);
  const server = http.createServer(handleRequest);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  OTPValt server running at:`);
    console.log(`  - Local:   http://localhost:${PORT}`);
    console.log(`  - Admin:   http://localhost:${PORT}/admin`);
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`  - Network: http://${net.address}:${PORT}`);
        }
      }
    }
    console.log('');
  });
}

module.exports = handleRequest;
