'use strict';
/* Hub Google Sheet ⇄ MySQL: the robot tabs of the hub sheet (same headers as the Apps Script robot wrote), in order.
   Used by cli.js migrate (sheet → MySQL, once) and core/mirror.js (MySQL → sheet, every tick and after every tap). */
const TABS = {
  Trips: ['trips', 'trip_id', [['Trip ID', 'trip_id'], ['Vehicle no.', 'vehicle_no'], ['Vehicle type', 'vehicle_type'], ['Desk (O2D)', 'desk_o2d'], ['First CN at', 'first_cn_at'], ['LRs', 'lrs'], ['Pkgs', 'pkgs'],
    ['Loaded kg', 'loaded_kg'], ['Capacity kg', 'capacity_kg'], ['Fill %', 'fill_pct'], ['Capacity cft', 'capacity_cft'], ['Planned stops', 'planned_stops'], ['Stops done', 'stops_done'], ['Now at (GPS)', 'now_at_gps'],
    ['GPS time', 'gps_time'], ['GPS source', 'gps_source'], ['Km to Rewari', 'km_to_rewari'], ['Closest to Rewari (km)', 'closest_to_rewari_km'], ['Standing since', 'standing_since'], ['Rewari in at', 'rewari_in_at'],
    ['Rewari in by', 'rewari_in_by'], ['Rewari out at', 'rewari_out_at'], ['PLANNED · decision by', 'planned_decision_by'], ['ACTUAL · decided at', 'actual_decided_at'], ['Decided by', 'decided_by'],
    ['Vehicle closing status', 'vehicle_closing_status'], ['Closing note', 'closing_note'], ['Hold reason (vehicle)', 'hold_reason_vehicle'], ['Hold release by', 'hold_release_by'],
    ['Return load / next trip', 'return_load_next_trip'], ['Trip status', 'trip_status'], ['Flag', 'flag'], ['Next action by', 'next_action_by'], ['Driver mobile', 'driver_mobile'], ['Driver link', 'driver_link'],
    ['Stop state (robot)', 'stop_state'], ['Updated at', 'updated_at']]],
  'Trip LRs': ['lrs', 'lr_no', [['Trip ID', 'trip_id'], ['LR no.', 'lr_no'], ['CN date', 'cn_date'], ['Series / office', 'series_office'], ['O2D', 'o2d'], ['Billing party', 'billing_party'], ['Consignee', 'consignee'],
    ['From', 'from_place'], ['Destination', 'destination'], ['Consignee pincode', 'consignee_pincode'], ['Pkgs', 'pkgs'], ['Weight kg', 'weight_kg'], ['E-way bill no.', 'ewb_no'], ['E-way valid until', 'ewb_valid_until'],
    ['Planned at Rewari (robot)', 'planned_at_rewari'], ['Optional stop (robot)', 'optional_stop'], ['Optional stop decision', 'optional_stop_decision'], ['Rewari decision', 'rewari_decision'], ['Decided at', 'decided_at'],
    ['Decided by', 'decided_by'], ['Pkgs offloaded', 'pkgs_offloaded'], ['Shortage / damage', 'shortage_damage'], ['Photo', 'photo'], ['Hold reason', 'hold_reason'], ['Release by', 'release_by'],
    ['Onward vehicle', 'onward_vehicle'], ['Onward own / market', 'onward_kind'], ['Onward driver mobile', 'onward_driver_mobile'], ['Onward loaded at', 'onward_loaded_at'], ['Part B status', 'part_b_status'],
    ['Delivered at', 'delivered_at'], ['Reached at', 'reached_at'], ['LR status', 'lr_status'], ['Updated at', 'updated_at']]],
  'Hub Events': ['events', '', [['At', 'at'], ['Hub', 'hub'], ['Who (doer)', 'who'], ['Login', 'login'], ['Trip ID', 'trip_id'], ['Vehicle', 'vehicle'], ['LR no.', 'lr_no'], ['Action', 'action'], ['Pkgs', 'pkgs'],
    ['Shortage / damage', 'shortage_damage'], ['Photo', 'photo'], ['Reason', 'reason'], ['Release by', 'release_by'], ['Note', 'note']]],
  'Halt Cards': ['halts', 'card_id', [['Card ID', 'card_id'], ['Trip ID', 'trip_id'], ['Vehicle', 'vehicle'], ['Place', 'place'], ['Lat', 'lat'], ['Lng', 'lng'], ['Standing since', 'standing_since'], ['Hours', 'hours'],
    ['Card', 'card'], ['Desk status', 'desk_status'], ['Desk note', 'desk_note'], ['Answered at', 'answered_at'], ['Answered by', 'answered_by'], ['Check again at', 'check_again_at'], ['Detention from', 'detention_from'],
    ['Driver said', 'driver_said'], ['Driver reason', 'driver_reason'], ['Driver voice', 'driver_voice'], ['Driver POD photo', 'driver_pod_photo'], ['Driver at', 'driver_at'], ['GPS km to consignee', 'gps_km_to_consignee'], ['Flag', 'flag']]],
  'Driver Links': ['driver_links', 'token', [['Token', 'token'], ['Trip ID', 'trip_id'], ['Vehicle', 'vehicle'], ['Driver mobile', 'driver_mobile'], ['Created at', 'created_at'], ['Link', 'link'], ['Sent at', 'sent_at'],
    ['Sent via', 'sent_via'], ['Last answer at', 'last_answer_at']]],
  'Delivery Board': ['board', 'row_key', [['Key', 'row_key'], ['Vehicle no.', 'vehicle_no'], ['Status', 'status'], ['Reason', 'reason'], ['Booking office', 'booking_office'], ['Booking contact', 'booking_contact'],
    ['CNs', 'cns'], ['CN count', 'cn_count'], ['First CN date', 'first_cn_date'], ['Billing party', 'billing_party'], ['Consignee', 'consignee'], ['Destination', 'destination'], ['Pkgs', 'pkgs'], ['Weight kg', 'weight_kg'],
    ['To-pay ₹', 'to_pay'], ['GPS now', 'gps_now'], ['GPS time', 'gps_time'], ['Km to destination', 'km_to_destination'], ['Reached at', 'reached_at'], ['Reached by', 'reached_by'], ['Days at party', 'days_at_party'],
    ['Unloading started', 'unloading_started'], ['Unloaded at', 'unloaded_at'], ['Unloaded by', 'unloaded_by'], ['Detention ₹/day', 'detention_per_day'], ['Detention confirmed by', 'detention_confirmed_by'],
    ['Payment collected', 'payment_collected'], ['Instruction', 'instruction'], ['Client rule', 'client_rule'], ['Last escalation', 'last_escalation'], ['Escalations', 'escalations'], ['Desk note', 'desk_note'],
    ['Updated at', 'updated_at'], ['Updated by', 'updated_by'], ['Lat', 'lat'], ['Lng', 'lng'], ['Consignor', 'consignor']]],
  'Damage & Claims': ['damage', 'report_id', [['Report ID', 'report_id'], ['At', 'at'], ['By', 'by_name'], ['Vehicle no.', 'vehicle_no'], ['LR / CN', 'lr_cn'], ['Consignor', 'consignor'], ['Consignee', 'consignee'],
    ['Booking office', 'booking_office'], ['Type', 'type'], ['Qty', 'qty'], ['Unit', 'unit'], ['Seal OK', 'seal_ok'], ['What happened', 'what_happened'], ['Photos', 'photos'], ['Repeat for consignor (30 days)', 'repeat_30d'],
    ['Mailed to', 'mailed_to'], ['Status', 'status'], ['Booking reply / claim', 'booking_reply']]],
  'Geo Cache': ['geo_cache', 'q_key', [['Query', 'query'], ['Lat', 'lat'], ['Lng', 'lng'], ['At', 'at']]],
};
const HR = 3, FIRST = 4;   // header row / first data row of every robot tab (as the Apps Script robot made them)
module.exports = { TABS, HR, FIRST };
