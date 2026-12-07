'use strict';
/* BRL Hub Desk · JNPT hub desk API (release 1, 20 Nov 2026): the board for Vaishali's phone, and her taps. */
const J = require('../core/jnpt'), A = require('./auth');
const data = (R) => J.data(R, A);
const act = (R, p) => J.act(R, A, p);
const P = require('../core/jnpt_plan');
const plan = (R) => P.data(R, A), planAct = (R, p) => P.act(R, A, p), suggest = (R, p) => P.suggest(R, A, p);
const JM = require('../core/jnpt_mail');
const mails = (R) => JM.data(R, A), mailAct = (R, p) => JM.act(R, A, p), mailPreview = (R, p) => JM.preview(R, A, p);
const JPY = require('../core/jnpt_party'), statusDraft = (R, p) => JPY.statusDraft(R, A, p), chargeAsk = (R, p) => JPY.chargeAsk(R, A, p);   // r15
const JI = require('../core/jnpt_indent'), north = (R) => JI.data(R, A), northAct = (R, p) => JI.act(R, A, p);   // r17: North truck requests
module.exports = { data, act, plan, planAct, suggest, mails, mailAct, mailPreview, statusDraft, chargeAsk, north, northAct };
