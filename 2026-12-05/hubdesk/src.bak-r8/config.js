'use strict';
/* loads config.js from the project folder (copy config.sample.js → config.js). Path can be changed with HUB_CONFIG=/path/config.js */
const path = require('path'), fs = require('fs');
const file = process.env.HUB_CONFIG || path.join(__dirname, '..', 'config.js');
if (!fs.existsSync(file)) { console.error('BRL Hub Desk: copy config.sample.js to config.js and fill it in (' + file + ')'); process.exit(1); }
module.exports = require(file);
