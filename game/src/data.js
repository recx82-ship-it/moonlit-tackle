// Moonlit Tackle — data: fish species, tackle upgrades, baits.
// Every name, colour and number here was invented for this game.
'use strict';

// rarity tiers: weight in the bite table, score multiplier
const RARITIES = {
  common:    { label: 'Common',    mult: 1 },
  uncommon:  { label: 'Uncommon',  mult: 2 },
  rare:      { label: 'Rare',      mult: 4 },
  epic:      { label: 'Epic',      mult: 8 },
  legendary: { label: 'Legendary', mult: 16 },
};

// zone: where it likes to feed — 'shallows' | 'mid' | 'deep' (cast distance)
// bait: favourite bait id (bites sooner, weighs heavier) or null
// fight: 0..1 how hard it pulls during the reel-in
const SPECIES = [
  { id:'minnow',   name:'Puddle Minnow',   emoji:'🐟', rarity:'common',    kg:[0.05,0.3],  coins:4,   fight:0.08, zone:'shallows', bait:null,     body:'#b8c7d9', belly:'#eef4fb', fin:'#7e97b5', pattern:'plain',  blurb:'Barely a mouthful, but it counts.' },
  { id:'perch',    name:'Dusk Perch',      emoji:'🐠', rarity:'common',    kg:[0.2,0.9],   coins:9,   fight:0.18, zone:'shallows', bait:'worm',   body:'#7fae5a', belly:'#e8f0c8', fin:'#e08a3c', pattern:'bars',   blurb:'Stripes like evening shadows.' },
  { id:'bream',    name:'Lantern Bream',   emoji:'🐟', rarity:'common',    kg:[0.4,1.6],   coins:13,  fight:0.24, zone:'mid',      bait:'worm',   body:'#c9a84c', belly:'#f7ead0', fin:'#9a7a30', pattern:'scales', blurb:'Glows faintly in the lantern light.' },
  { id:'trout',    name:'Cinder Trout',    emoji:'🐟', rarity:'uncommon',  kg:[0.5,2.2],   coins:22,  fight:0.38, zone:'mid',      bait:'shrimp', body:'#8a6a9e', belly:'#f2d8e8', fin:'#d65a7a', pattern:'spots',  blurb:'Speckled like sparks off a fire.' },
  { id:'pike',     name:'Reed Pike',       emoji:'🐊', rarity:'uncommon',  kg:[1.0,4.5],   coins:34,  fight:0.5,  zone:'shallows', bait:'shrimp', body:'#4d7a4a', belly:'#dfe8c8', fin:'#2e5230', pattern:'bars',   blurb:'Lurks in the reeds, all teeth.' },
  { id:'catfish',  name:'Mudwhisker',      emoji:'🐡', rarity:'uncommon',  kg:[1.5,6.0],   coins:40,  fight:0.55, zone:'deep',     bait:'worm',   body:'#5a6274', belly:'#c8cdd8', fin:'#39404f', pattern:'plain',  blurb:'Whiskers first, questions later.' },
  { id:'koi',      name:'Ember Koi',       emoji:'🎏', rarity:'rare',      kg:[0.8,3.0],   coins:75,  fight:0.45, zone:'mid',      bait:'glow',   body:'#f2f0e6', belly:'#ffffff', fin:'#e05a2a', pattern:'patches',blurb:'Orange patches like banked coals.' },
  { id:'eel',      name:'Velvet Eel',      emoji:'🪱', rarity:'rare',      kg:[0.6,2.8],   coins:82,  fight:0.62, zone:'deep',     bait:'glow',   body:'#2e4a5e', belly:'#7ab8c9', fin:'#1c303f', pattern:'plain',  blurb:'Slips through the dark like ribbon.' },
  { id:'sturgeon', name:'Old Granite',     emoji:'🦈', rarity:'rare',      kg:[4.0,14.0],  coins:120, fight:0.78, zone:'deep',     bait:'shrimp', body:'#6e7a86', belly:'#d8dee6', fin:'#47525e', pattern:'scales', blurb:'Older than the dock. Nearly.' },
  { id:'moonfish', name:'Moonfish',        emoji:'🌙', rarity:'epic',      kg:[1.2,4.0],   coins:190, fight:0.7,  zone:'deep',     bait:'glow',   body:'#cfd8ff', belly:'#ffffff', fin:'#8a9be8', pattern:'spots',  blurb:'Only rises when the moon does.' },
  { id:'aurora',   name:'Aurora Salmon',   emoji:'🐠', rarity:'epic',      kg:[2.0,7.0],   coins:240, fight:0.82, zone:'mid',      bait:'glow',   body:'#3fae9e', belly:'#d8f7ee', fin:'#7a5ae0', pattern:'patches',blurb:'Scales shift green to violet.' },
  { id:'leviathan',name:'The Moonlit Leviathan', emoji:'👑', rarity:'legendary', kg:[12.0,30.0], coins:600, fight:0.97, zone:'deep', bait:'glow',   body:'#24306e', belly:'#aebfff', fin:'#ffd24d', pattern:'spots',  blurb:'The lake keeps one secret. This is it.' },
];

// Tackle tracks: 4 tiers each (index 0 = what you start with).
const TACKLE = {
  rod:  { label:'Rod',  emoji:'🎣', tiers:[
    { name:'Willow Switch',  cost:0,   note:'Cast wobble ±9' },
    { name:'Bamboo Rod',     cost:45,  note:'Cast wobble ±6' },
    { name:'Carbon Rod',     cost:110, note:'Cast wobble ±3.5' },
    { name:'Moonwood Rod',   cost:220, note:'Cast wobble ±1.5' } ] },
  line: { label:'Line', emoji:'🧵', tiers:[
    { name:'Twine',          cost:0,   note:'Tension limit 100' },
    { name:'Braided Line',   cost:40,  note:'Tension limit 118' },
    { name:'Silksteel Line', cost:100, note:'Tension limit 138' },
    { name:'Starlight Line', cost:200, note:'Tension limit 162' } ] },
  lure: { label:'Lure', emoji:'🪝', tiers:[
    { name:'Plain Hook',     cost:0,   note:'Ordinary luck' },
    { name:'Brass Spinner',  cost:50,  note:'Rarer fish notice you' },
    { name:'Glass Minnow',   cost:120, note:'Much rarer fish' },
    { name:'Moon Pearl Lure',cost:240, note:'Legends come calling' } ] },
};

const BAITS = [
  { id:'worm',   name:'Garden Worms', emoji:'🪱', cost:0,  note:'Free, honest, perch-approved.' },
  { id:'shrimp', name:'River Shrimp', emoji:'🦐', cost:18, note:'Trout, pike & sturgeon love them.' },
  { id:'glow',   name:'Glow Grubs',   emoji:'💡', cost:42, note:'Night fish cannot resist the glow.' },
];

const ZONES = {
  shallows: { label:'the shallows', min:0,  max:38 },
  mid:      { label:'mid-water',    min:38, max:72 },
  deep:     { label:'the deep',     min:72, max:101 },
};
