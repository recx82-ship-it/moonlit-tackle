// Moonlit Tackle — a dusk-to-moonrise fishing game.
// Cast into feeding rings, watch the bobber, hook on the "!", then reel
// against a fighting fish without snapping the line. Sell the catch, upgrade
// rod / line / lure / bait, and fill the journal before the moon is high.
// All art is drawn in code on canvas; all sound is WebAudio synth.
'use strict';

/* ---------- seeded RNG (mulberry32) ---------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let rng = mulberry32(parseInt(params.get('seed') || '0', 10) || (Math.random() * 1e9 | 0));
const rand = (lo, hi) => lo + rng() * (hi - lo);
const pick = arr => arr[Math.floor(rng() * arr.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- canvas ---------- */
const cv = document.getElementById('scene');
const ctx = cv.getContext('2d');
const W = 1280, H = 720, SURFACE = 452;         // waterline y
const DOCK_X = 268, ANGLER = { x: 238, y: 408 }; // feet on the dock
const powerToX = p => 345 + (p / 100) * 555;     // cast power -> landing x (clear of sidebar)

/* ---------- game state ---------- */
const G = {
  state: 'title',        // title|idle|charging|casting|waiting|bite|reeling|caught|shop|journal|paused|dayend
  prevState: 'idle',
  t: 0, day: 1, castsLeft: 12, clockMin: 17 * 60,
  coins: 40, score: 0, dayScore: 0, streak: 0, bestStreak: 0,
  tackle: { rod: 0, line: 0, lure: 0 }, bait: 'worm', baitsOwned: { worm: true },
  aim: 55, power: 0, chargeDir: 1, holding: false,
  rings: [],             // feeding rings {power, r}
  cast: null,            // {power, x, zone, ringBonus, species, kg, biteIn, nibbleIn, dip}
  fish: null,            // reeling fish {species, kg, dist, tension, stamina, surge, surgeIn, leap}
  caughtToday: [],       // {species, kg, coins, perfect}
  journal: {},           // speciesId -> {count, bestKg}
  particles: [], ripples: [], shadows: [], toastUntil: 0,
  message: '', shotFrozen: !!SHOT,
};
SPECIES.forEach(s => G.journal[s.id] = { count: 0, bestKg: 0 });
for (let i = 0; i < 7; i++) G.shadows.push(newShadow(true));
function newShadow(anywhere) {
  return { x: anywhere ? rand(330, 920) : (rng() < 0.5 ? 320 : 930), y: rand(505, 665),
           vx: rand(14, 42) * (rng() < 0.5 ? -1 : 1), size: rand(16, 44), ph: rand(0, 6.28) };
}
const tensionLimit = () => [100, 118, 138, 162][G.tackle.line];
const rodWobble = () => [9, 6, 3.5, 1.5][G.tackle.rod];
const clockStr = () => `${String(Math.floor(G.clockMin / 60) % 24).padStart(2, '0')}:${String(G.clockMin % 60).padStart(2, '0')}`;
const zoneOf = p => p < ZONES.shallows.max ? 'shallows' : p < ZONES.mid.max ? 'mid' : 'deep';

/* ---------- DOM helpers ---------- */
const $ = id => document.getElementById(id);
const overlay = $('overlay');
function toast(text, secs = 1.6) {
  const el = $('toast'); el.textContent = text; el.style.opacity = 1;
  G.toastUntil = performance.now() + secs * 1000;
}
function setPrompt(html) { $('prompt').innerHTML = html; }
function refreshHUD() {
  $('chip-clock').textContent = `🌙 ${clockStr()}`;
  $('chip-casts').textContent = `🎣 Casts ${G.castsLeft}`;
  $('chip-coins').textContent = `🪙 ${G.coins}`;
  $('chip-caught').textContent = `🐟 Caught ${G.caughtToday.length}`;
  $('chip-score').textContent = `⭐ ${G.score}`;
  const rod = TACKLE.rod.tiers[G.tackle.rod], line = TACKLE.line.tiers[G.tackle.line],
        lure = TACKLE.lure.tiers[G.tackle.lure], bait = BAITS.find(b => b.id === G.bait);
  $('tackle').innerHTML =
    `🎣 <b>${rod.name}</b> · 🧵 <b>${line.name}</b><br>🪝 <b>${lure.name}</b> · ${bait.emoji} <b>${bait.name}</b>` +
    (G.streak > 1 ? `<br>🔥 Catch streak ×${G.streak}` : '');
  $('catch-count').textContent = G.caughtToday.length ? `(${G.caughtToday.length} · ${G.caughtToday.reduce((a, c) => a + c.coins, 0)}🪙)` : '';
  $('catch-list').innerHTML = G.caughtToday.length
    ? [...G.caughtToday].reverse().slice(0, 4).map(c =>
        `<li><span class="rar-${c.species.rarity}">${c.species.emoji} ${c.species.name}${c.perfect ? ' ✨' : ''}</span>` +
        `<span>${c.kg.toFixed(2)} kg · ${c.coins}🪙</span></li>`).join('')
    : '<li class="empty">Nothing yet — the lake is waiting…</li>';
  const found = SPECIES.filter(s => G.journal[s.id].count > 0).length;
  const next = SPECIES.find(s => G.journal[s.id].count === 0);
  $('goal').innerHTML =
    `📖 Journal <b>${found}/${SPECIES.length}</b> species` +
    (next ? `<br>Next mystery: a <b>${RARITIES[next.rarity].label}</b> fish in ${ZONES[next.zone].label}` +
            (next.bait ? `, fond of ${BAITS.find(b => b.id === next.bait).name.toLowerCase()}` : '') + '.' : '<br>👑 Every species found!') +
    `<br>🌙 Night fish rise after <b>21:00</b> — save a deep cast and glow grubs for them.` +
    `<br>🏆 Day goal: land <b>10 fish</b> for a ★★★ moonrise.`;
}
function setMeter(label, frac, hint, zone) {
  $('meter-label').textContent = label;
  $('meter-fill').style.transform = `scaleX(${1 - clamp(frac, 0, 1)})`;
  $('meter-hint').textContent = hint || '';
  const z = $('meter-zone');
  if (zone) { z.style.display = 'block'; z.style.left = zone[0] * 100 + '%'; z.style.width = (zone[1] - zone[0]) * 100 + '%'; }
  else z.style.display = 'none';
}

/* ---------- feeding rings & species draw ---------- */
function newRings() {
  G.rings = [];
  const zones = [['shallows', 14, 32], ['mid', 46, 66], ['deep', 80, 97]];
  for (const [, lo, hi] of zones) if (rng() < 0.85) G.rings.push({ power: rand(lo, hi), r: rand(26, 40) });
  if (!G.rings.length) G.rings.push({ power: rand(45, 65), r: 34 });
}
function drawSpecies(zone, ringBonus) {
  const late = G.clockMin >= 21 * 60;             // after 21:00 the night fish rise
  const lureBoost = [1, 1.7, 2.8, 4.5][G.tackle.lure];
  const weights = SPECIES.map(s => {
    let w = { common: 100, uncommon: 46, rare: 17, epic: 6, legendary: 1.4 }[s.rarity];
    if (s.rarity !== 'common') w *= lureBoost;
    if (s.zone === zone) w *= 3.2; else if (Math.abs(ZONES[s.zone].min - ZONES[zone].min) > 40) w *= 0.25;
    if (s.bait === G.bait) w *= 2.6;
    if (ringBonus) w *= (s.rarity === 'common' ? 0.8 : 1.9);
    if ((s.id === 'moonfish' || s.id === 'leviathan') && !late) w *= 0.04;
    if (late && (s.rarity === 'epic' || s.rarity === 'legendary')) w *= 2.2;
    return w;
  });
  let total = weights.reduce((a, b) => a + b, 0), roll = rng() * total;
  for (let i = 0; i < SPECIES.length; i++) { roll -= weights[i]; if (roll <= 0) return SPECIES[i]; }
  return SPECIES[0];
}

/* ---------- flow ---------- */
function startDay(keepProgress) {
  G.castsLeft = 12; G.clockMin = 17 * 60; G.caughtToday = []; G.dayScore = 0; G.streak = 0;
  G.cast = null; G.fish = null; G.state = 'idle'; newRings(); hideOverlay();
  setPrompt(`Day ${G.day} on the lake. <b>← →</b> aim, <b>hold SPACE</b> to charge, release to cast into a <b>feeding ring</b>.`);
  refreshHUD();
}
function beginCharge() {
  if (G.state !== 'idle' || G.castsLeft <= 0) return;
  G.state = 'charging'; G.power = 0; G.chargeDir = 1; Sound.unlock();
  setPrompt('Charging… release at the power you want. <b>Feeding rings</b> mean faster, rarer bites!');
}
function releaseCast() {
  if (G.state !== 'charging') return;
  const wobble = rand(-rodWobble(), rodWobble());
  const power = clamp(G.power + wobble, 4, 100);
  const zone = zoneOf(power);
  const ring = G.rings.find(r => Math.abs(powerToX(power) - powerToX(r.power)) < r.r);
  G.castsLeft--; G.clockMin += 35;
  const species = drawSpecies(zone, !!ring);
  const baitMatch = species.bait === G.bait;
  const kg = rand(species.kg[0], species.kg[1]) * (baitMatch ? rand(1.05, 1.3) : 1);
  G.cast = { power, x: powerToX(power), zone, ringBonus: !!ring, species, kg,
             biteIn: rand(2.2, 5.5) * (ring ? 0.55 : 1) * (baitMatch ? 0.7 : 1),
             nibbleIn: rand(0.9, 1.8), dip: 0, fly: 0 };
  G.state = 'casting'; Sound.cast();
  setPrompt(ring ? '🎯 <b>Right in a feeding ring!</b> Something is already circling…' :
            `Cast into <b>${ZONES[zone].label}</b>. Watch the bobber…`);
  refreshHUD();
}
function landCast() {
  G.state = 'waiting'; Sound.splash();
  ripple(G.cast.x, SURFACE + 4, 46); splash(G.cast.x, SURFACE, 16);
}
function hookAttempt() {
  if (G.state === 'waiting') {           // yanked too early — fish spooked
    Sound.escape(); splash(G.cast.x, SURFACE, 22); ripple(G.cast.x, SURFACE + 4, 60);
    G.streak = 0; G.cast = null;
    setPrompt('<span class="bad">Too soon!</span> You yanked the bait away and spooked the fish. Wait for the <b>!</b>');
    afterCast();
  } else if (G.state === 'bite') {
    const perfect = G.cast.biteAge < 0.28;
    const s = G.cast.species;
    G.fish = { species: s, kg: G.cast.kg, dist: 26 + G.cast.power * 0.72, tension: 18,
               stamina: 1 - (perfect ? 0.3 : 0), surge: 0, surgeWarn: 0,
               surgeIn: rand(1.6, 3.2), leap: 0, perfect, x: G.cast.x };
    G.cast = null; G.state = 'reeling'; Sound.hook(); splash(G.fish.x, SURFACE, 26);
    toast(perfect ? '✨ PERFECT HOOK!' : '🎣 HOOKED!', 1.2);
    setPrompt(`<b>Fish on!</b> Hold <b>SPACE / mouse</b> to reel. Keep tension out of the <span class="bad">red</span> — ease off when it surges!`);
  }
}
function loseFish(reason) {
  const s = G.fish.species;
  if (reason === 'snap') { Sound.snap(); toast('💥 LINE SNAPPED!', 1.6); }
  else { Sound.escape(); toast('🐟 IT GOT AWAY…', 1.6); }
  splash(G.fish.x, SURFACE, 30); G.streak = 0; G.fish = null;
  setPrompt(reason === 'snap'
    ? `<span class="bad">The line snapped!</span> That ${s.name} was too much for your ${TACKLE.line.tiers[G.tackle.line].name}. A stronger line (Shop, <b>S</b>) holds more tension.`
    : `<span class="bad">It shook the hook</span> and vanished into the dark. Reel it closer before it recovers.`);
  afterCast();
}
function landFish() {
  const f = G.fish, s = f.species;
  const coins = Math.round(s.coins * (0.55 + f.kg / s.kg[1]) * (f.perfect ? 1.25 : 1));
  const points = Math.round(f.kg * 12 * RARITIES[s.rarity].mult) + (f.perfect ? 25 : 0);
  G.coins += coins; G.score += points; G.dayScore += points;
  G.streak++; G.bestStreak = Math.max(G.bestStreak, G.streak);
  G.caughtToday.push({ species: s, kg: f.kg, coins, perfect: f.perfect });
  const j = G.journal[s.id]; j.count++; j.bestKg = Math.max(j.bestKg, f.kg);
  G.fish = null; G.state = 'caught';
  Sound.catchFanfare(['common','uncommon','rare','epic','legendary'].indexOf(s.rarity));
  setTimeout(() => Sound.coin(), 450);
  splash(300, SURFACE - 6, 34); refreshHUD();
  showCaught(s, f.kg, coins, points, f.perfect);
}
function afterCast() {
  refreshHUD();
  if (G.castsLeft <= 0) { setTimeout(showDayEnd, 900); G.state = 'idle'; }
  else { G.state = 'idle'; newRings(); }
}

/* ---------- overlays ---------- */
function hideOverlay() { overlay.className = ''; overlay.innerHTML = ''; }
function showPanel(html) { overlay.innerHTML = `<div class="panel">${html}</div>`; overlay.className = 'show'; }
function showTitle() {
  G.state = 'title';
  showPanel(`
    <div class="sub">dusk · a quiet lake · one lantern</div>
    <h1>🌙 MOONLIT<br>TACKLE</h1>
    <p>Twelve casts between sunset and moonrise. Land in the feeding rings,
       hook on the <b>!</b>, and reel against fish that fight back — then spend
       your coins on better tackle and hunt the Moonlit Leviathan.</p>
    <div class="howto">
      <div><b>🎯 Cast</b>← → aim, hold SPACE to charge, release into a glowing feeding ring.</div>
      <div><b>❗ Hook</b>Ignore nibbles. Press SPACE the instant the <b>!</b> appears — fast hooks are perfect.</div>
      <div><b>🧵 Reel</b>Hold to reel, ease off on surges. Red tension snaps the line!</div>
    </div>
    <button class="big" id="ov-start">🎣 Start fishing</button>
    <p style="font-size:13px">S shop · J journal · P pause · M mute · R restart &nbsp;|&nbsp; mouse works too</p>`);
  $('ov-start').onclick = () => { Sound.unlock(); Sound.click(); startDay(false); };
}
function showCaught(s, kg, coins, points, perfect) {
  const j = G.journal[s.id];
  showPanel(`
    <div class="sub">${perfect ? '✨ perfect hook · ' : ''}<span class="rar-${s.rarity}">${RARITIES[s.rarity].label}</span> catch #${G.caughtToday.length} today</div>
    <div class="bigfish">${s.emoji}</div>
    <h2 class="rar-${s.rarity}">${s.name}</h2>
    <p><i>${s.blurb}</i></p>
    <div class="catch-stats">
      <div><b>${kg.toFixed(2)} kg</b><span>weight</span></div>
      <div><b>+${coins} 🪙</b><span>sold for</span></div>
      <div><b>+${points} ⭐</b><span>score</span></div>
      <div><b>${j.count}×</b><span>in journal</span></div>
    </div>
    <button class="big" id="ov-keep">${G.castsLeft > 0 ? `Keep fishing (${G.castsLeft} casts left)` : 'See the day’s tally'}</button>`);
  $('ov-keep').onclick = () => { Sound.click(); hideOverlay(); afterCast();
    if (G.state === 'idle' && G.castsLeft > 0)
      setPrompt(`Nice one. <b>${G.castsLeft} casts</b> left before moonrise — rings have moved!`); };
  $('ov-keep').focus();
}
function showShop() {
  if (['reeling', 'bite', 'charging', 'casting'].includes(G.state)) return;
  G.prevState = G.state === 'shop' || G.state === 'journal' ? G.prevState : G.state;
  G.state = 'shop';
  const item = (key) => {
    const t = TACKLE[key], tier = G.tackle[key], cur = t.tiers[tier], next = t.tiers[tier + 1];
    return `<div class="shop-item"><b>${t.emoji} ${t.label}: ${cur.name}</b>
      <span class="pips">${'●'.repeat(tier + 1)}${'○'.repeat(3 - tier)}</span>
      <p>${cur.note}${next ? ` → <b>${next.name}</b>: ${next.note}` : ' — best there is!'}</p>
      <div class="row"><span>${next ? next.cost + ' 🪙' : 'MAX'}</span>
      ${next ? `<button data-buy="${key}" ${G.coins < next.cost ? 'disabled' : ''}>Upgrade</button>` : ''}</div></div>`;
  };
  const baitItem = b => `<div class="shop-item"><b>${b.emoji} ${b.name}</b>${G.bait === b.id ? ' <span class="rar-uncommon">· in use</span>' : ''}
    <p>${b.note}</p><div class="row"><span>${G.baitsOwned[b.id] ? 'owned' : b.cost + ' 🪙'}</span>
    <button data-bait="${b.id}" ${G.bait === b.id || (!G.baitsOwned[b.id] && G.coins < b.cost) ? 'disabled' : ''}>
    ${G.baitsOwned[b.id] ? 'Use this bait' : 'Buy & use'}</button></div></div>`;
  showPanel(`<h2>🛒 The Tackle Shop</h2>
    <p>You have <b>${G.coins} 🪙</b>. Better tackle = steadier casts, stronger line, rarer fish.</p>
    <div class="shop-grid">${item('rod')}${item('line')}${item('lure')}${BAITS.map(baitItem).join('')}</div>
    <button class="big" id="ov-close">Back to the lake</button>`);
  overlay.querySelectorAll('[data-buy]').forEach(btn => btn.onclick = () => {
    const key = btn.dataset.buy, next = TACKLE[key].tiers[G.tackle[key] + 1];
    if (G.coins < next.cost) { Sound.deny(); return; }
    G.coins -= next.cost; G.tackle[key]++; Sound.buy(); refreshHUD(); showShop();
    toast(`${TACKLE[key].emoji} ${next.name}!`, 1.2);
  });
  overlay.querySelectorAll('[data-bait]').forEach(btn => btn.onclick = () => {
    const b = BAITS.find(x => x.id === btn.dataset.bait);
    if (!G.baitsOwned[b.id]) { if (G.coins < b.cost) { Sound.deny(); return; } G.coins -= b.cost; G.baitsOwned[b.id] = true; }
    G.bait = b.id; Sound.buy(); refreshHUD(); showShop();
  });
  $('ov-close').onclick = closePanel;
}
function showJournal() {
  if (['reeling', 'bite', 'charging', 'casting'].includes(G.state)) return;
  G.prevState = G.state === 'shop' || G.state === 'journal' ? G.prevState : G.state;
  G.state = 'journal';
  const found = SPECIES.filter(s => G.journal[s.id].count > 0).length;
  showPanel(`<h2>📖 Catch Journal — ${found}/${SPECIES.length} species</h2>
    <p>Every species in the lake, and the best of each you have landed.</p>
    <div class="journal-grid">${SPECIES.map(s => {
      const j = G.journal[s.id];
      return j.count
        ? `<div class="journal-item"><b class="rar-${s.rarity}">${s.emoji} ${s.name}</b> · ${RARITIES[s.rarity].label}
           <p>${s.blurb}</p><span class="best">caught ${j.count}× · best ${j.bestKg.toFixed(2)} kg · feeds in ${ZONES[s.zone].label}</span></div>`
        : `<div class="journal-item undiscovered"><b>❓ Undiscovered</b> · ${RARITIES[s.rarity].label}
           <p>Something ${s.rarity === 'common' ? 'small' : s.rarity} feeds in ${ZONES[s.zone].label}…</p></div>`;
    }).join('')}</div>
    <button class="big" id="ov-close">Back to the lake</button>`);
  $('ov-close').onclick = closePanel;
}
function closePanel() {
  Sound.click(); hideOverlay();
  G.state = G.prevState === 'title' ? 'title' : 'idle';
  if (G.state === 'title') showTitle();
}
function showDayEnd() {
  G.state = 'dayend'; Sound.dayEnd();
  const totalKg = G.caughtToday.reduce((a, c) => a + c.kg, 0);
  const earned = G.caughtToday.reduce((a, c) => a + c.coins, 0);
  const best = [...G.caughtToday].sort((a, b) => b.coins - a.coins)[0];
  const found = SPECIES.filter(s => G.journal[s.id].count > 0).length;
  const stars = G.caughtToday.length >= 10 ? '★★★' : G.caughtToday.length >= 7 ? '★★☆' : G.caughtToday.length >= 4 ? '★☆☆' : '☆☆☆';
  showPanel(`<div class="sub">the moon is high · day ${G.day} done</div>
    <h2>🌕 Moonrise Tally</h2><div style="font-size:34px;color:#ffd24d">${stars}</div>
    <table class="summary">
      <tr><td>🐟 Fish caught</td><td>${G.caughtToday.length} / 12 casts</td></tr>
      <tr><td>⚖️ Total weight</td><td>${totalKg.toFixed(2)} kg</td></tr>
      <tr><td>🪙 Coins earned</td><td>${earned} (purse: ${G.coins})</td></tr>
      <tr><td>⭐ Day score</td><td>${G.dayScore} (total ${G.score})</td></tr>
      <tr><td>🔥 Best streak</td><td>×${G.bestStreak}</td></tr>
      ${best ? `<tr><td>🏆 Best catch</td><td>${best.species.emoji} ${best.species.name}, ${best.kg.toFixed(2)} kg</td></tr>` : ''}
      <tr><td>📖 Journal</td><td>${found}/${SPECIES.length} species</td></tr>
    </table>
    <p>${found >= SPECIES.length ? '👑 Every species found — the lake has no secrets left!' :
         'Spend coins in the shop, try glow grubs after 21:00, and the deep water hides legends…'}</p>
    <button class="big" id="ov-next">🌅 Fish day ${G.day + 1}</button>
    <button id="ov-shop2">🛒 Shop first</button>`);
  $('ov-next').onclick = () => { G.day++; Sound.click(); startDay(true); };
  $('ov-shop2').onclick = () => { G.prevState = 'dayend'; showShop(); $('ov-close').onclick = showDayEnd; };
}
function togglePause() {
  if (G.state === 'paused') { hideOverlay(); G.state = G.prevState; }
  else if (!['title', 'dayend', 'shop', 'journal', 'caught'].includes(G.state)) {
    G.prevState = G.state; G.state = 'paused';
    showPanel(`<h2>⏸ Paused</h2><p>The lake waits. ${G.castsLeft} casts left, ${G.caughtToday.length} fish caught, ${G.coins} 🪙 in the purse.</p>
      <button class="big" id="ov-resume">Resume</button> <button id="ov-restart">Restart day</button>`);
    $('ov-resume').onclick = togglePause;
    $('ov-restart').onclick = () => { hideOverlay(); startDay(true); };
  }
}

/* ---------- particles & ripples ---------- */
function splash(x, y, n) {
  for (let i = 0; i < n; i++) G.particles.push({
    x: x + rand(-8, 8), y, vx: rand(-70, 70), vy: rand(-190, -60), life: rand(0.35, 0.7), r: rand(1.5, 3.5) });
}
function ripple(x, y, maxR) { G.ripples.push({ x, y, r: 4, maxR, a: 0.55 }); }

/* ---------- update ---------- */
function update(dt) {
  G.t += dt;
  for (const sh of G.shadows) {
    sh.x += sh.vx * dt; sh.ph += dt * 3;
    if (G.cast && (G.state === 'waiting' || G.state === 'bite') && Math.abs(sh.x - G.cast.x) < 190)
      sh.x += Math.sign(G.cast.x - sh.x) * 26 * dt;         // curious fish drift to the bobber
    if (sh.x < 315) sh.vx = Math.abs(sh.vx); if (sh.x > 935) sh.vx = -Math.abs(sh.vx);
  }
  G.particles = G.particles.filter(p => (p.life -= dt) > 0);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; }
  G.ripples = G.ripples.filter(r => (r.r += 42 * dt) < r.maxR);
  if (rng() < dt * 0.7) ripple(rand(350, 920), SURFACE + rand(6, 120), rand(24, 60));
  if (performance.now() > G.toastUntil) $('toast').style.opacity = 0;

  switch (G.state) {
    case 'charging':
      G.power += G.chargeDir * dt * 78;
      if (G.power >= 100) { G.power = 100; G.chargeDir = -1; }
      if (G.power <= 0) { G.power = 0; G.chargeDir = 1; }
      break;
    case 'casting':
      G.cast.fly += dt / 0.75;
      if (G.cast.fly >= 1) landCast();
      break;
    case 'waiting': {
      const c = G.cast; c.dip = Math.max(0, c.dip - dt * 3);
      c.nibbleIn -= dt; c.biteIn -= dt;
      if (c.nibbleIn <= 0 && c.biteIn > 0.8) { c.nibbleIn = rand(1.1, 2.4); c.dip = 0.55; Sound.nibble(); ripple(c.x, SURFACE + 4, 30); }
      if (c.biteIn <= 0) {
        G.state = 'bite'; c.biteAge = 0; c.dip = 1; Sound.bite();
        splash(c.x, SURFACE, 14); ripple(c.x, SURFACE + 4, 70);
        setPrompt('<b style="font-size:24px">❗ BITE! Press SPACE / click NOW!</b>');
      }
      break;
    }
    case 'bite':
      G.cast.biteAge += dt;
      if (G.cast.biteAge > 0.95) {
        Sound.escape(); splash(G.cast.x, SURFACE, 18); G.streak = 0; G.cast = null;
        setPrompt('<span class="bad">Too slow — it spat the hook.</span> React the instant the <b>!</b> shows.');
        afterCast();
      }
      break;
    case 'reeling': {
      const f = G.fish, s = f.species, limit = tensionLimit();
      f.leap = Math.max(0, f.leap - dt * 1.6);
      if (f.surgeWarn > 0) { f.surgeWarn -= dt; if (f.surgeWarn <= 0) { f.surge = rand(0.65, 0.95); Sound.surge(); } }
      else if (f.surge > 0) f.surge -= dt;
      else { f.surgeIn -= dt; if (f.surgeIn <= 0) { f.surgeWarn = 0.7; f.surgeIn = rand(2.0, 3.6) / (0.4 + f.stamina); } }
      const surging = f.surge > 0;
      if (G.holding) {
        const reelRate = (13 + G.tackle.rod * 2.2) * (1.25 - s.fight * 0.55) * (1.35 - f.stamina * 0.5);
        f.dist -= reelRate * dt;
        f.tension += (16 + s.fight * 34 + (surging ? 46 : 0)) * dt * (0.55 + f.stamina * 0.6);
        if (f.tension < limit * 0.72) f.stamina = Math.max(0, f.stamina - dt * 0.055); // tired fish, calmer surges
        if (rng() < dt * 9) Sound.reelTick();
        if (rng() < dt * 2.2) { f.leap = 1; splash(f.x, SURFACE, 10); }
      } else {
        f.tension -= 58 * dt;
        f.dist += (surging ? 7.5 : 2.6) * s.fight * dt * (0.4 + f.stamina);  // it takes line back
      }
      f.tension = clamp(f.tension, 0, limit + 30);
      f.x = powerToX(clamp((f.dist - 26) / 0.72, 2, 100));
      if (f.tension >= limit) loseFish('snap');
      else if (f.dist >= 112) loseFish('escape');
      else if (f.dist <= 4) landFish();
      break;
    }
  }
  updateMeter();
}
function updateMeter() {
  const f = G.fish;
  if (G.state === 'charging')
    setMeter('CAST POWER', G.power / 100,
      `Release to land in ${ZONES[zoneOf(G.power)].label} · aim marker ${Math.round(G.aim)}`,
      [clamp((G.aim - 6) / 100, 0, 1), clamp((G.aim + 6) / 100, 0, 1)]);
  else if (G.state === 'reeling' && f) {
    const limit = tensionLimit(), frac = f.tension / limit;
    setMeter(f.surgeWarn > 0 ? '⚠ SURGE COMING — EASE OFF!' : f.surge > 0 ? '💢 IT SURGES!' : 'LINE TENSION',
      frac, `${f.species.emoji} ${f.species.name} · ${Math.max(0, f.dist).toFixed(0)} m out · stamina ${Math.round(f.stamina * 100)}%`,
      [0, 0.72]);
    $('meter-label').style.color = frac > 0.85 ? '#ff9d9d' : frac > 0.65 ? '#ffd24d' : '#aebfff';
  } else if (G.state === 'waiting')
    setMeter('WATCH THE BOBBER…', 0.06 + 0.05 * Math.sin(G.t * 2), 'Nibbles are lies. Wait for the ❗', null);
  else if (G.state === 'bite')
    setMeter('❗ HOOK IT NOW!', 1 - G.cast.biteAge / 0.95, 'SPACE / click!', [0, 0.7]);
  else if (G.state === 'idle')
    setMeter('READY TO CAST', G.aim / 100, `Aim ${Math.round(G.aim)} → ${ZONES[zoneOf(G.aim)].label} · hold SPACE to charge`,
      [clamp((G.aim - 6) / 100, 0, 1), clamp((G.aim + 6) / 100, 0, 1)]);
  else setMeter('MOONLIT TACKLE', 0, '', null);
}

/* ---------- drawing ---------- */
function drawFishShape(x, y, size, s, flip, alpha, leapTilt = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(leapTilt); ctx.scale(flip * size / 50, size / 50);
  ctx.globalAlpha = alpha;
  // tail
  ctx.fillStyle = s.fin;
  ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(-56, -20); ctx.lineTo(-50, 0); ctx.lineTo(-56, 20); ctx.closePath(); ctx.fill();
  // body
  const g = ctx.createLinearGradient(0, -22, 0, 22);
  g.addColorStop(0, s.body); g.addColorStop(0.65, s.body); g.addColorStop(1, s.belly);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-38, 0);
  ctx.bezierCurveTo(-20, -24, 22, -26, 44, -4);
  ctx.bezierCurveTo(50, 2, 44, 8, 34, 14);
  ctx.bezierCurveTo(14, 26, -22, 22, -38, 0); ctx.fill();
  // pattern, clipped to body
  ctx.save(); ctx.clip();
  if (s.pattern === 'bars') { ctx.fillStyle = 'rgba(20,30,20,.35)';
    for (let i = -2; i < 3; i++) ctx.fillRect(i * 16 - 4, -26, 7, 52); }
  if (s.pattern === 'spots') { ctx.fillStyle = 'rgba(255,255,255,.55)';
    [[-18,-8],[-2,4],[12,-10],[24,2],[2,-14],[-26,6]].forEach(([px,py]) => { ctx.beginPath(); ctx.arc(px, py, 3.4, 0, 7); ctx.fill(); }); }
  if (s.pattern === 'patches') { ctx.fillStyle = s.fin; ctx.globalAlpha = alpha * 0.75;
    [[-14,-6,13],[14,4,16],[30,-8,9]].forEach(([px,py,r]) => { ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill(); }); }
  if (s.pattern === 'scales') { ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      ctx.beginPath(); ctx.arc(-24 + i * 14 + (j % 2) * 7, -12 + j * 12, 8, 0.3, 2.8); ctx.stroke(); } }
  ctx.restore();
  // dorsal + pectoral fins
  ctx.fillStyle = s.fin;
  ctx.beginPath(); ctx.moveTo(-8, -20); ctx.quadraticCurveTo(6, -34, 20, -19); ctx.quadraticCurveTo(4, -15, -8, -20); ctx.fill();
  ctx.beginPath(); ctx.moveTo(14, 10); ctx.quadraticCurveTo(26, 24, 12, 26); ctx.quadraticCurveTo(6, 16, 14, 10); ctx.fill();
  // gill + eye + mouth
  ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(26, 0, 15, -1.1, 1.1); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(34, -6, 5, 0, 7); ctx.fill();
  ctx.fillStyle = '#10182e'; ctx.beginPath(); ctx.arc(35.5, -6, 2.8, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.45)';
  ctx.beginPath(); ctx.arc(46, 4, 5, 2.6, 4.4); ctx.stroke();
  ctx.restore();
}
function drawScene() {
  const dayFrac = clamp((G.clockMin - 17 * 60) / (7 * 60), 0, 1);   // dusk -> night
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, SURFACE);
  sky.addColorStop(0, dayFrac < 0.5 ? '#2b3a7a' : '#101a44');
  sky.addColorStop(0.55, dayFrac < 0.5 ? '#7a4a8e' : '#2a2a63');
  sky.addColorStop(1, dayFrac < 0.5 ? '#e88a4d' : '#4a3a72');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, SURFACE);
  // stars fade in
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 90; i++) {
    const sx = (i * 173.3) % W, sy = (i * 97.7) % 330;
    ctx.globalAlpha = dayFrac * (0.35 + 0.65 * Math.abs(Math.sin(G.t * 1.3 + i)));
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;
  // moon rises
  const mx = 800, my = lerp(360, 118, dayFrac);
  const mg = ctx.createRadialGradient(mx, my, 10, mx, my, 120);
  mg.addColorStop(0, 'rgba(255,244,200,.85)'); mg.addColorStop(0.35, 'rgba(255,238,180,.28)'); mg.addColorStop(1, 'rgba(255,238,180,0)');
  ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 120, 0, 7); ctx.fill();
  ctx.fillStyle = '#fdf3cf'; ctx.beginPath(); ctx.arc(mx, my, 38, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(210,190,140,.5)';
  [[-12,-8,8],[14,10,6],[4,-18,5]].forEach(([dx,dy,r]) => { ctx.beginPath(); ctx.arc(mx+dx, my+dy, r, 0, 7); ctx.fill(); });
  // mountains + treeline
  ctx.fillStyle = '#26305e';
  ctx.beginPath(); ctx.moveTo(0, SURFACE);
  [[0,360],[150,268],[300,352],[470,246],[640,344],[800,282],[960,356],[1120,300],[1280,352],[1280,SURFACE]]
    .forEach(([x,y]) => ctx.lineTo(x, y));
  ctx.fill();
  ctx.fillStyle = '#16224a';
  ctx.beginPath(); ctx.moveTo(0, SURFACE);
  for (let x = 0; x <= W; x += 46) ctx.lineTo(x, SURFACE - 34 - 26 * Math.abs(Math.sin(x * 0.021 + 2)));
  ctx.lineTo(W, SURFACE); ctx.fill();
  // pines
  ctx.fillStyle = '#0e1a3c';
  for (let i = 0; i < 26; i++) {
    const px = 18 + i * 50 + (i % 3) * 9, ph = 44 + (i * 37) % 38;
    ctx.beginPath(); ctx.moveTo(px, SURFACE - 8 - ph); ctx.lineTo(px - 13, SURFACE - 6); ctx.lineTo(px + 13, SURFACE - 6); ctx.fill();
  }
  // water
  const wat = ctx.createLinearGradient(0, SURFACE, 0, H);
  wat.addColorStop(0, dayFrac < 0.5 ? '#3a5a96' : '#1d3268');
  wat.addColorStop(0.25, '#1c3a72'); wat.addColorStop(1, '#0a1a42');
  ctx.fillStyle = wat; ctx.fillRect(0, SURFACE, W, H - SURFACE);
  // moon glitter path
  for (let i = 0; i < 46; i++) {
    const gy = SURFACE + 8 + i * 5.6, spread = 14 + i * 2.6;
    const gx = mx + Math.sin(i * 12.9898) * spread + Math.sin(G.t * 2 + i) * 5;
    ctx.fillStyle = `rgba(255,240,190,${0.34 - i * 0.006})`;
    ctx.fillRect(gx - 12 - i * 0.5, gy, 24 + i, 2.4);
  }
  // surface shimmer lines
  ctx.strokeStyle = 'rgba(190,215,255,.28)'; ctx.lineWidth = 1.6;
  for (let i = 0; i < 22; i++) {
    const y = SURFACE + 10 + (i * 53) % 240, x = ((i * 211 + G.t * (14 + i)) % 1150);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 34 + (i % 4) * 14, y); ctx.stroke();
  }
  // underwater fish shadows
  for (const sh of G.shadows) {
    const flip = sh.vx > 0 ? 1 : -1;
    ctx.save(); ctx.translate(sh.x, sh.y + Math.sin(sh.ph) * 4); ctx.scale(flip, 1);
    ctx.fillStyle = 'rgba(6,14,38,.5)';
    ctx.beginPath(); ctx.ellipse(0, 0, sh.size, sh.size * 0.36, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-sh.size, 0); ctx.lineTo(-sh.size * 1.45, -sh.size * 0.42);
    ctx.lineTo(-sh.size * 1.45, sh.size * 0.42); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // feeding rings
  if (['idle', 'charging', 'title'].includes(G.state)) {
    for (const r of G.rings) {
      const x = powerToX(r.power), pulse = 1 + Math.sin(G.t * 3.2 + r.power) * 0.12;
      ctx.strokeStyle = 'rgba(255,210,77,.9)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, SURFACE + 8, r.r * pulse, r.r * 0.3 * pulse, 0, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,210,77,.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(x, SURFACE + 8, r.r * 0.62 * pulse, r.r * 0.19 * pulse, 0, 0, 7); ctx.stroke();
      ctx.fillStyle = '#ffd24d'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🐟', x, SURFACE - 12 + Math.sin(G.t * 3 + r.power) * 3);
    }
    // aim marker
    if (G.state !== 'title') {
      const ax = powerToX(G.state === 'charging' ? G.power : G.aim);
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.setLineDash([5, 6]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(ax, SURFACE + 8, 20, 7, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(ZONES[zoneOf(G.state === 'charging' ? G.power : G.aim)].label, ax, SURFACE + 34);
    }
  }
  // ripples
  for (const r of G.ripples) {
    ctx.strokeStyle = `rgba(205,228,255,${r.a * (1 - r.r / r.maxR)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.3, 0, 0, 7); ctx.stroke();
  }
  // lily pads + reeds
  for (const [lx, ly, lr] of [[392, 566, 26], [880, 618, 32], [640, 668, 24], [452, 652, 19]]) {
    ctx.fillStyle = '#2e6e4a'; ctx.beginPath(); ctx.ellipse(lx, ly, lr, lr * 0.42, 0, 0.5, 6.6); ctx.fill();
    ctx.fillStyle = '#3f9264'; ctx.beginPath(); ctx.ellipse(lx - 4, ly - 3, lr * 0.7, lr * 0.28, 0, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#f2a7c3'; ctx.beginPath(); ctx.arc(880, 606, 7, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2a5e42'; ctx.lineWidth = 3.4;
  for (let i = 0; i < 14; i++) {
    const rx = 306 + i * 9, sway = Math.sin(G.t * 1.4 + i) * 5;
    ctx.beginPath(); ctx.moveTo(rx, SURFACE + 66);
    ctx.quadraticCurveTo(rx + sway, SURFACE + 6, rx + sway * 1.7, SURFACE - 42 - (i * 23) % 44); ctx.stroke();
  }
  drawDockAndAngler();
  drawLineAndBobber();
  // splash particles
  ctx.fillStyle = 'rgba(220,240,255,.92)';
  for (const p of G.particles) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
  // fireflies
  for (let i = 0; i < 16; i++) {
    const fx = 120 + ((i * 149 + G.t * 22) % 820), fy = 380 + Math.sin(G.t * 1.7 + i * 2.4) * 42 + (i % 4) * 16;
    ctx.fillStyle = `rgba(255,236,150,${0.35 + 0.6 * Math.abs(Math.sin(G.t * 2.2 + i))})`;
    ctx.beginPath(); ctx.arc(fx, fy, 2.4, 0, 7); ctx.fill();
  }
  // vignette
  const vg = ctx.createRadialGradient(470, 360, 380, 470, 360, 900);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,4,16,.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}
function rodTip(bend) {
  const base = { x: ANGLER.x + 26, y: ANGLER.y - 62 };
  const ang = -0.72 + bend * 0.5;
  return { base, tip: { x: base.x + Math.cos(ang) * 168, y: base.y + Math.sin(ang) * 168 }, ang };
}
function drawDockAndAngler() {
  // dock
  ctx.fillStyle = '#4a3520';
  ctx.fillRect(28, ANGLER.y + 4, DOCK_X + 46, 16);
  ctx.fillStyle = '#5d4429';
  for (let x = 34; x < DOCK_X + 66; x += 42) ctx.fillRect(x, ANGLER.y + 4, 36, 15);
  ctx.fillStyle = '#3a2a18';
  [70, 190, 300].forEach(x => ctx.fillRect(x, ANGLER.y + 18, 15, 96));
  ctx.fillStyle = 'rgba(120,170,230,.16)';
  [70, 190, 300].forEach(x => ctx.fillRect(x - 5, SURFACE + 52, 25, 4));
  // tackle box + bucket
  ctx.fillStyle = '#a83a32'; ctx.fillRect(96, ANGLER.y - 24, 52, 28);
  ctx.fillStyle = '#c94f45'; ctx.fillRect(96, ANGLER.y - 30, 52, 9);
  ctx.strokeStyle = '#7c2822'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(122, ANGLER.y - 30, 15, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#7e8ca3'; ctx.beginPath();
  ctx.moveTo(166, ANGLER.y - 26); ctx.lineTo(198, ANGLER.y - 26); ctx.lineTo(193, ANGLER.y + 4); ctx.lineTo(171, ANGLER.y + 4); ctx.fill();
  if (G.caughtToday.length) drawFishShape(182, ANGLER.y - 30, 34, G.caughtToday[G.caughtToday.length - 1].species, 1, 1, -0.5);
  // lantern post
  ctx.fillStyle = '#2c2114'; ctx.fillRect(52, ANGLER.y - 118, 8, 122);
  const lg = ctx.createRadialGradient(56, ANGLER.y - 128, 4, 56, ANGLER.y - 128, 95);
  lg.addColorStop(0, 'rgba(255,196,86,.75)'); lg.addColorStop(1, 'rgba(255,196,86,0)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(56, ANGLER.y - 128, 95, 0, 7); ctx.fill();
  ctx.fillStyle = '#1c1c26'; ctx.fillRect(44, ANGLER.y - 146, 25, 34);
  ctx.fillStyle = '#ffcf6e'; ctx.fillRect(48, ANGLER.y - 141, 17, 24);
  ctx.fillStyle = '#fff3c4'; ctx.beginPath();
  ctx.ellipse(56, ANGLER.y - 129, 4.5, 8 + Math.sin(G.t * 9) * 1.4, 0, 0, 7); ctx.fill();
  // angler (silhouette with warm rim)
  const bob = Math.sin(G.t * 1.8) * 1.6, ax = ANGLER.x, ay = ANGLER.y + bob;
  ctx.strokeStyle = '#141c36'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(ax, ay - 58); ctx.lineTo(ax - 13, ay); ctx.stroke();      // back leg
  ctx.beginPath(); ctx.moveTo(ax + 2, ay - 58); ctx.lineTo(ax + 20, ay - 2); ctx.stroke(); // front leg
  ctx.lineWidth = 17;
  ctx.beginPath(); ctx.moveTo(ax, ay - 56); ctx.quadraticCurveTo(ax + 8, ay - 92, ax + 14, ay - 112); ctx.stroke(); // torso
  ctx.fillStyle = '#1d2a52'; ctx.beginPath(); ctx.arc(ax + 17, ay - 128, 15, 0, 7); ctx.fill(); // head
  ctx.fillStyle = '#e8a33d';                                                              // hat
  ctx.beginPath(); ctx.ellipse(ax + 17, ay - 138, 25, 6, -0.08, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(ax + 15, ay - 144, 14, 9, -0.08, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#c94f45'; ctx.fillRect(ax + 2, ay - 118, 24, 8);                        // scarf
  // arms to rod grip
  const { base } = rodTip(0);
  ctx.strokeStyle = '#141c36'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(ax + 12, ay - 104); ctx.lineTo(base.x - 6, base.y + 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ax + 10, ay - 96); ctx.lineTo(base.x + 16, base.y - 4); ctx.stroke();
  // rod (bends with tension / charge)
  const bend = G.state === 'reeling' && G.fish ? clamp(G.fish.tension / tensionLimit(), 0, 1)
             : G.state === 'charging' ? -G.power / 160 : 0.08;
  const { tip } = rodTip(bend);
  ctx.strokeStyle = '#6e4a26'; ctx.lineWidth = 4.6;
  ctx.beginPath(); ctx.moveTo(base.x - 24, base.y + 26);
  ctx.quadraticCurveTo((base.x + tip.x) / 2, (base.y + tip.y) / 2 - bend * 26, tip.x, tip.y); ctx.stroke();
  ctx.strokeStyle = '#c9d4ea'; ctx.lineWidth = 1.4;
  for (let i = 1; i <= 4; i++) {
    const px = lerp(base.x, tip.x, i / 4.4), py = lerp(base.y, tip.y, i / 4.4) - bend * 12 * Math.sin(i / 4.4 * Math.PI);
    ctx.beginPath(); ctx.arc(px, py + 4, 3.4, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = '#39496e'; ctx.beginPath(); ctx.arc(base.x - 2, base.y + 14, 8, 0, 7); ctx.fill(); // reel
  G._tip = tip;
}
function drawLineAndBobber() {
  const tip = G._tip || rodTip(0).tip;
  ctx.strokeStyle = 'rgba(240,246,255,.9)'; ctx.lineWidth = 1.8;
  const bobber = (x, y, dip) => {
    ctx.fillStyle = '#e23b30'; ctx.beginPath(); ctx.arc(x, y - dip * 7, 8, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y - dip * 7, 8, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#ffd24d'; ctx.fillRect(x - 1.6, y - 19 - dip * 7, 3.2, 12);
  };
  if (G.state === 'casting' && G.cast) {
    const t = G.cast.fly, x = lerp(tip.x, G.cast.x, t),
          y = lerp(tip.y, SURFACE, t) - Math.sin(t * Math.PI) * 130;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + x) / 2, Math.min(tip.y, y) - 26, x, y); ctx.stroke();
    bobber(x, y, 0);
  } else if ((G.state === 'waiting' || G.state === 'bite') && G.cast) {
    const c = G.cast, y = SURFACE + 2 + Math.sin(G.t * 2.6) * 2.4;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + c.x) / 2, SURFACE - 66, c.x, y - c.dip * 7); ctx.stroke();
    bobber(c.x, y, c.dip);
    if (G.state === 'bite') {
      ctx.font = '900 54px sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 7; ctx.strokeStyle = '#7a1e12';
      const bounce = Math.abs(Math.sin(G.t * 10)) * 9;
      ctx.strokeText('!', c.x, SURFACE - 52 - bounce);
      ctx.fillStyle = '#ffd24d'; ctx.fillText('!', c.x, SURFACE - 52 - bounce);
    }
  } else if (G.state === 'reeling' && G.fish) {
    const f = G.fish, leapY = Math.sin(clamp(f.leap, 0, 1) * Math.PI) * 74;
    const fy = SURFACE + 16 - leapY;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + f.x) / 2, SURFACE - 88 + f.tension * 0.4, f.x + 34, fy - 8); ctx.stroke();
    // the fish itself, fighting at the surface
    const size = clamp(56 + f.kg * 7, 58, 150);
    if (f.species.rarity === 'epic' || f.species.rarity === 'legendary') {
      const glow = ctx.createRadialGradient(f.x, fy, 6, f.x, fy, size);
      glow.addColorStop(0, 'rgba(255,220,120,.5)'); glow.addColorStop(1, 'rgba(255,220,120,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(f.x, fy, size, 0, 7); ctx.fill();
    }
    drawFishShape(f.x, fy, size, f.species, -1, 1, -0.35 + Math.sin(G.t * 7) * 0.14 - leapY * 0.004);
    if (rng() < 0.3) splash(f.x + rand(-26, 26), SURFACE + 4, 2);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${f.species.emoji} ${f.species.name} · ${f.kg.toFixed(2)} kg`, f.x, fy - size * 0.62 - 14);
  } else if (G.state === 'caught' && G.caughtToday.length) {
    const c = G.caughtToday[G.caughtToday.length - 1];
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(330, SURFACE - 96); ctx.stroke();
    drawFishShape(322, SURFACE - 62, clamp(60 + c.kg * 8, 64, 140), c.species, -1, 1, 0.9);
  } else {
    // idle: line dangles from the tip
    const sway = Math.sin(G.t * 1.6) * 7;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo(tip.x + 16 + sway, tip.y + 74, tip.x + 8 + sway, tip.y + 128); ctx.stroke();
    bobber(tip.x + 8 + sway, tip.y + 134, 0);
  }
}

/* ---------- input ---------- */
function press() {
  Sound.unlock();
  if (G.shotFrozen) return;
  if (G.state === 'idle') { G.holding = true; beginCharge(); }
  else if (G.state === 'waiting' || G.state === 'bite') hookAttempt();
  else if (G.state === 'reeling') G.holding = true;
}
function release() {
  if (G.state === 'charging') releaseCast();
  G.holding = false;
}
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') {
    e.preventDefault();
    if (G.state === 'title') { Sound.unlock(); startDay(false); return; }
    if (k === ' ') press();
    else if (G.state === 'caught') $('ov-keep')?.click();
  }
  else if (k === 'arrowleft' || k === 'a') G.aim = clamp(G.aim - 4, 4, 100);
  else if (k === 'arrowright' || k === 'd') G.aim = clamp(G.aim + 4, 4, 100);
  else if (k === 's') G.state === 'shop' ? closePanel() : showShop();
  else if (k === 'j') G.state === 'journal' ? closePanel() : showJournal();
  else if (k === 'p' || k === 'escape') togglePause();
  else if (k === 'm') toggleMute();
  else if (k === 'r' && G.state !== 'title') { hideOverlay(); startDay(true); }
});
addEventListener('keyup', e => { if (e.key === ' ') { e.preventDefault(); release(); } });
cv.addEventListener('pointerdown', e => { e.preventDefault(); press(); });
addEventListener('pointerup', release);
cv.addEventListener('pointermove', e => {
  if (G.state !== 'idle') return;
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * (W / r.width);
  G.aim = clamp(((x - 345) / 555) * 100, 4, 100);
});
function toggleMute() { $('btn-mute').textContent = Sound.toggleMute() ? '🔇' : '🔊'; }
$('btn-shop').onclick = () => G.state === 'shop' ? closePanel() : showShop();
$('btn-journal').onclick = () => G.state === 'journal' ? closePanel() : showJournal();
$('btn-pause').onclick = togglePause;
$('btn-mute').onclick = toggleMute;
$('btn-restart').onclick = () => { if (G.state !== 'title') { hideOverlay(); startDay(true); } };

/* ---------- fit 1280x720 into the window ---------- */
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  $('wrap').style.transform = `scale(${s})`;
  $('wrap').style.marginLeft = Math.max(0, (innerWidth - W * s) / 2) + 'px';
}
addEventListener('resize', fit); fit();

/* ---------- screenshot staging (?shot=1..4&seed=12) ---------- */
function stageShot(n) {
  G.t = 2.4; G.day = 2; G.clockMin = 20 * 60 + 35; G.castsLeft = 6;
  G.coins = 186; G.score = 742; G.dayScore = 388; G.streak = 3; G.bestStreak = 3;
  G.tackle = { rod: 1, line: 1, lure: 1 }; G.bait = 'shrimp'; G.baitsOwned.shrimp = true;
  const byId = id => SPECIES.find(s => s.id === id);
  G.caughtToday = [
    { species: byId('perch'), kg: 0.62, coins: 11, perfect: false },
    { species: byId('bream'), kg: 1.21, coins: 16, perfect: true },
    { species: byId('trout'), kg: 1.74, coins: 31, perfect: false },
    { species: byId('pike'), kg: 3.18, coins: 47, perfect: false },
    { species: byId('koi'), kg: 2.05, coins: 88, perfect: true },
  ];
  G.caughtToday.forEach(c => { G.journal[c.species.id].count = 2; G.journal[c.species.id].bestKg = c.kg; });
  G.journal.minnow = { count: 4, bestKg: 0.24 };
  newRings();
  if (n === 1) {           // reeling a Moonfish, surge warning up
    G.state = 'reeling';
    G.fish = { species: byId('moonfish'), kg: 2.86, dist: 41, tension: 71, stamina: 0.52,
               surge: 0, surgeWarn: 0.5, surgeIn: 3, leap: 0.55, perfect: true, x: powerToX(21) };
    G.fish.x = 648;
    setPrompt('<b>Fish on!</b> Hold <b>SPACE / mouse</b> to reel. Keep tension out of the <span class="bad">red</span> — ease off when it surges!');
  } else if (n === 2) {    // the bite moment in a feeding ring
    G.state = 'bite';
    G.cast = { power: 84, x: powerToX(84), zone: 'deep', ringBonus: true,
               species: byId('sturgeon'), kg: 8.4, biteIn: 0, nibbleIn: 9, dip: 1, fly: 1, biteAge: 0.12 };
    setPrompt('<b style="font-size:24px">❗ BITE! Press SPACE / click NOW!</b>');
  } else if (n === 3) {    // caught card, counted in the log
    G.caughtToday.push({ species: byId('aurora'), kg: 4.62, coins: 214, perfect: true });
    G.journal.aurora = { count: 1, bestKg: 4.62 };
    G.coins = 400; G.score = 1018; G.castsLeft = 5; G.state = 'caught';
    setPrompt('What a fish! The journal grows…');
    showCaught(byId('aurora'), 4.62, 214, 276, true);
  } else {                 // tackle shop
    G.state = 'idle'; showShop();
    setPrompt('Coins well spent: a stronger line holds a surging fish.');
  }
  refreshHUD(); updateMeter();
}

/* ---------- main loop ---------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!G.shotFrozen && G.state !== 'paused') update(dt);
  else if (performance.now() > G.toastUntil) $('toast').style.opacity = 0;
  drawScene();
  requestAnimationFrame(frame);
}
if (SHOT) stageShot(parseInt(SHOT, 10) || 1);
else { newRings(); showTitle(); refreshHUD(); updateMeter(); }
window.__game = G;   // read by the play-test harness
requestAnimationFrame(frame);
