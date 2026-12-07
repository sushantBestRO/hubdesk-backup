'use strict';
/* BRL Hub Desk · JNPT hub desk API (release 1, 20 Nov 2026): the board for Vaishali's phone, and her taps. */
const J = require('../core/jnpt'), A = require('./auth');
const data = (R) => J.data(R, A);
const act = (R, p) => J.act(R, A, p);
module.exports = { data, act };
