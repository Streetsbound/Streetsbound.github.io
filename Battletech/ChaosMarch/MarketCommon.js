// Shared code for BringaDropship.html and BrowseMarkets.html. Both pages read the same sheet tabs
// (Markets, Listings, MarketStock, Bids, Players) through the API, so there is one source of truth.
// PUT YOUR WEB APP URL HERE (ends in /exec)
var API_URL = 'https://script.google.com/macros/s/AKfycby2nQGq3TQ72GH1ryxCK4v5PeTPpk1S1XtpIoOWuMdwi_K4nG-Bs7YVdXfXqEvjL9Pt/exec';

function $(id) { return document.getElementById(id); }
function fmt(n) { return Number(n).toLocaleString('en-US'); }
function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; }

async function api(body) {
  body.auth = { player_id: $('pid').value.trim(), passphrase: $('pass').value };
  var res = await fetch(API_URL, { method: 'POST', body: JSON.stringify(body) });
  var data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Unknown error');
  return data;
}

var M = { markets: [], listings: [], stock: [], bids: [], me: null, ship: null };

/* ---- shipping quote: flat fee + per-jump fee, or free pick-up at the market ---- */
async function loadShipping() {
  try { var r = await fetch('market_shipping.json'); M.ship = await r.json(); M.ship.idx = {}; M.ship.systems.forEach(function (n, i) { M.ship.idx[n] = i; }); }
  catch (e) { M.ship = null; }
}
function shipName(system) { return (M.ship && M.ship.aliases[system]) || system; }
function jumpsBetween(a, b) {
  if (!M.ship) return null;
  var i = M.ship.idx[shipName(a)], j = M.ship.idx[shipName(b)];
  if (i === undefined || j === undefined) return null;
  var v = M.ship.jumps[i][j]; return v < 0 ? null : v;
}
/** '' = pick up at the market (free). Otherwise the destination system name. Returns text for a table cell. */
function shipQuote(system, dest) {
  if (!dest) return 'Pick-up: free';
  if (shipName(system) === shipName(dest)) return 'Same system: ' + fmt(M.ship.flat);
  var j = jumpsBetween(system, dest);
  if (j === null) return 'Ask the GM';
  return fmt(M.ship.flat + M.ship.per_jump * j) + ' (' + j + ' jump' + (j === 1 ? '' : 's') + ')';
}
function fillShipTo(sel) {
  var cur = sel.value; sel.innerHTML = '<option value="">Pick up at the market (free)</option>';
  if (M.ship) M.ship.systems.slice().sort().forEach(function (n) { var o = document.createElement('option'); o.value = n; o.textContent = 'Ship to ' + n; sel.appendChild(o); });
  try { sel.value = cur || localStorage.getItem('cm_shipto') || ''; } catch (e) {}
}
function shipLine() {
  return M.ship ? 'Shipping is ' + fmt(M.ship.flat) + ' plus ' + fmt(M.ship.per_jump) + ' per jump for each unit, charged when you win. Pick up at the market instead and it is free.' : '';
}

async function loadPlayers() {
  try {
    var res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action: 'list_players' }) });
    var d = await res.json();
    if (!d.ok) throw new Error(d.error);
    var sel = $('pid'), last = '';
    try { last = localStorage.getItem('cm_player') || ''; } catch (e) {}
    sel.innerHTML = '';
    d.players.forEach(function (p) {
      var o = document.createElement('option'); o.value = p.player_id;
      o.textContent = p.name + (p.force_name && p.force_name !== p.name ? ' - ' + p.force_name : '');
      if (p.player_id === last) o.selected = true;
      sel.appendChild(o);
    });
  } catch (e) { $('loginOut').textContent = 'Could not load the player list: ' + e.message; }
}

async function loadMarketData() {
  var r = await Promise.all([api({ action: 'read', tab: 'Markets' }), api({ action: 'read', tab: 'Listings' }),
    api({ action: 'read', tab: 'MarketStock' }), api({ action: 'read', tab: 'Bids' }), api({ action: 'read', tab: 'Players' })]);
  M.markets = r[0].rows.filter(function (m) { return m.active !== false && m.market_id; });
  M.listings = r[1].rows.filter(function (l) { return l.status === 'Open'; });
  M.stock = r[2].rows.filter(function (s) { return s.status === 'Open'; });
  M.bids = r[3].rows.filter(function (b) { return b.status === 'Active'; });   // the server only sends your own bids
  var pid = $('pid').value.trim();
  M.me = r[4].rows.filter(function (p) { return p.player_id === pid; })[0] || null;
  M.byId = {}; M.markets.forEach(function (m) { M.byId[m.market_id] = m; });
}

function marketLabel(m) {
  if (!m) return '';
  return String(m.kind) === 'dans' ? "Discount Dan's Pick and Pull - " + m.system
    : m.system + ' (level ' + (m.market_level || '?') + ' market)';
}
function where(l) { return esc(l.system) + (l.hex ? ' (hex ' + esc(l.hex) + ')' : ''); }

function conditionText(l) {
  var parts = [];
  var al = num(l.armor_lost), at = num(l.armor_total), sl = num(l.structure_lost), st = num(l.structure_total);
  if (!al && !sl && !l.crits) return 'Undamaged';
  if (al) parts.push('armor ' + fmt(at - al) + '/' + fmt(at) + ' left');
  if (sl) parts.push('structure -' + fmt(sl) + (st ? ' of ' + fmt(st) : ''));
  if (l.crits) parts.push('crits: ' + l.crits);
  return parts.join('; ');
}
function myBid(listingId) { return M.bids.filter(function (b) { return b.listing_id === listingId; })[0] || null; }

function bidCell(l) {
  var b = myBid(l.listing_id), id = esc(l.listing_id);
  if (b) return 'Your sealed bid: <b>' + fmt(b.amount) + '</b><br><input size="10" id="bid_' + id + '" value="' + esc(b.amount) + '">' +
    ' <button data-act="bid" data-id="' + id + '">Change</button> <button data-act="withdraw" data-id="' + id + '">Withdraw</button>';
  return '<input size="10" id="bid_' + id + '" value="' + esc(l.reserve_price) + '"> <button data-act="bid" data-id="' + id + '">Bid</button>';
}

function unitTable(rows, withMarket, shipTo) {
  if (!rows.length) return '<p>Nothing listed.</p>';
  var h = '<table border="1" cellpadding="3"><tr><th>Where</th>' + (withMarket ? '<th>Market</th>' : '') +
    '<th>Type</th><th>Unit</th><th>Tons</th><th>BV</th><th>Condition</th><th>Reserve (C-Bills)</th><th>Shipping</th><th>Bid</th></tr>';
  rows.forEach(function (l) {
    var m = M.byId[l.market_id];
    h += '<tr><td>' + where(l) + '</td>' + (withMarket ? '<td>' + esc(marketLabel(m)) + '</td>' : '') +
      '<td>' + esc(l.category) + '</td><td>' + esc(l.name) + '</td><td align="right">' + esc(l.tonnage) + '</td><td align="right">' + (num(l.battle_value) ? fmt(l.battle_value) : '') + '</td>' +
      '<td>' + esc(conditionText(l)) + '</td><td align="right">' + fmt(l.reserve_price) + '</td><td>' + esc(shipQuote(l.system, shipTo)) + '</td><td>' + bidCell(l) + '</td></tr>';
  });
  return h + '</table>';
}

/** Wire up bid and withdraw buttons inside a container; `after` re-draws the page. */
function wireBids(container, msgEl, after) {
  container.addEventListener('click', async function (ev) {
    var btn = ev.target.closest('button[data-act]'); if (!btn) return;
    var id = btn.getAttribute('data-id'), act = btn.getAttribute('data-act');
    msgEl.textContent = '...';
    try {
      if (act === 'bid') {
        var amount = num($('bid_' + id).value.replace(/,/g, ''));
        var r = await api({ action: 'market_bid', listing_id: id, amount: amount });
        msgEl.textContent = 'Bid of ' + fmt(r.amount) + ' placed on ' + id + '. It is held from your balance until the auction closes. You have ' + fmt(r.available) + ' available.';
      } else {
        var w = await api({ action: 'market_withdraw_bid', listing_id: id });
        msgEl.textContent = 'Bid withdrawn on ' + id + '. You have ' + fmt(w.available) + ' available.';
      }
      await loadMarketData(); after();
    } catch (e) { msgEl.textContent = 'Error: ' + e.message; }
  });
}

function fundsLine() {
  if (!M.me) return '';
  return 'Balance: <b>' + fmt(num(M.me.balance)) + '</b> C-Bills (bids you have placed are already held back from this). Held in bids: ' + fmt(num(M.me.held_in_bids)) + '.';
}

function wireLogin(onReady) {
  loadPlayers();
  $('login').addEventListener('click', async function () {
    $('loginOut').textContent = 'Logging in...';
    try {
      await api({ action: 'login' });
      try { localStorage.setItem('cm_player', $('pid').value); } catch (e) {}
      $('loginOut').textContent = 'Logged in.';
      await loadMarketData(); await loadShipping();
      $('main').hidden = false;
      onReady();
    } catch (e) { $('loginOut').textContent = 'Error: ' + e.message; }
  });
}
