/**
 * 58z · HAND-OVER TO THE HUB APP — run ONCE as fms@ in Apps Script project "58 · Rewari Hub Desk"
 * (Apps Script → + file → paste → choose rhHandOverToApp → Run). It does two things:
 *   1. deletes the rhTick trigger (the Apps Script robot stops; the app at bestroadways.com/hub is the robot now)
 *   2. lets the app's service account write the robot tabs of the hub sheet (Trips, Trip LRs, Hub Events, Rewari Stock,
 *      Halt Cards, Available for load · NCR, Driver Links, Delivery Board, Damage & Claims, Geo Cache, Robot Log),
 *      which this project locked to fms@ only. The app then mirrors MySQL into those tabs after every tick and tap.
 * Nothing else changes: yellow tabs, O2D robots, client mails and the driver links all stay as they are.
 */
function rhHandOverToApp() {
  var SA = 'fleet-desk@brl-account-growth.iam.gserviceaccount.com';
  var HUB = '18JHev1DiLXazAQ4dAye-mUYyazozsGl5P5QholCH51U';
  var out = [];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'rhTick') { ScriptApp.deleteTrigger(t); out.push('rhTick trigger deleted'); }
  });
  var ss = SpreadsheetApp.openById(HUB);
  ss.getSheets().forEach(function (sh) {
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).concat(sh.getProtections(SpreadsheetApp.ProtectionType.RANGE)).forEach(function (p) {
      try { p.addEditor(SA); out.push(sh.getName() + ': app may write'); } catch (e) { out.push(sh.getName() + ': ' + e); }
    });
  });
  try { ss.addEditor(SA); } catch (e) {}
  Logger.log(out.join('\n'));
  try { SpreadsheetApp.getUi().alert(out.join('\n')); } catch (e) {}
  return out;
}
