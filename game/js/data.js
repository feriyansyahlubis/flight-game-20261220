// ============================================================================
// REDWALL COURIER — data.js
// Static campaign data: aircraft, weather fronts, sorties & objectives,
// refits, and feats. Every count in the dossier title is derived from these
// tables at runtime (see campaignTotals in game.js), never hard-coded prose.
// ============================================================================

// ---- Aircraft: 6 airframes, unlocked by campaign progress + credits -------
// speedKt: cruise ceiling · tankL: water tank litres · fuelL: fuel litres
// armor: damage soak multiplier · handling: bank/pitch authority
// scoopRate: litres/sec while skimming the river · price: credits (0 = owned)
export const AIRCRAFT = [
  { id: 'wren',    name: 'Wren Cub',        role: 'Trainer courier',    speedKt: 118, tankL: 600,  fuelL: 220, armor: 0.80, handling: 1.15, scoopRate: 260, price: 0,    unlockSortie: 0,  paint: '#f4e3c2', accent: '#c8432b' },
  { id: 'heron',   name: 'Heron Skimmer',   role: 'River scoop plane',  speedKt: 132, tankL: 1100, fuelL: 300, armor: 0.95, handling: 1.05, scoopRate: 420, price: 900,  unlockSortie: 2,  paint: '#eef3ee', accent: '#14707a' },
  { id: 'kestrel', name: 'Kestrel Post',    role: 'Fast mail runner',   speedKt: 158, tankL: 500,  fuelL: 340, armor: 0.85, handling: 1.25, scoopRate: 240, price: 1400, unlockSortie: 4,  paint: '#f7d774', accent: '#7a2d12' },
  { id: 'bison',   name: 'Bison Hauler',    role: 'Heavy water bomber', speedKt: 126, tankL: 2400, fuelL: 520, armor: 1.30, handling: 0.85, scoopRate: 620, price: 2600, unlockSortie: 6,  paint: '#e8e0d0', accent: '#8c3b1d' },
  { id: 'falcon',  name: 'Falcon Relay',    role: 'Storm runner',       speedKt: 172, tankL: 900,  fuelL: 460, armor: 1.05, handling: 1.30, scoopRate: 380, price: 3800, unlockSortie: 9,  paint: '#dfe9f2', accent: '#b3232a' },
  { id: 'condor',  name: 'Condor Crown',    role: 'Canyon flagship',    speedKt: 166, tankL: 3200, fuelL: 700, armor: 1.45, handling: 1.10, scoopRate: 800, price: 6000, unlockSortie: 11, paint: '#fff6e0', accent: '#0f5e68' },
];

// ---- Weather fronts: 5 named fronts with real flight-model effects -------
// windKt: steady crosswind push · gust: turbulence amplitude
// thermalFtMin: extra lift inside thermal columns · smoke: visibility loss
// closesField: home strip may close mid-sortie (divert-or-push decision)
export const WEATHER_FRONTS = [
  { id: 'calm',    name: 'Golden Calm',    windKt: 2,  gust: 0.05, thermalFtMin: 120,  smoke: 0.00, closesField: false, brief: 'Still evening air. Learn the canyon.' },
  { id: 'cross',   name: 'Crosswind Wall', windKt: 18, gust: 0.25, thermalFtMin: 200,  smoke: 0.05, closesField: false, brief: '18 kt across the strip. Crab on final.' },
  { id: 'devil',   name: 'Dust Devil Alley', windKt: 8, gust: 0.85, thermalFtMin: 350, smoke: 0.15, closesField: false, brief: 'Spinning dust columns wrench the wings.' },
  { id: 'thermal', name: 'Thermal Highway', windKt: 4, gust: 0.20, thermalFtMin: 900,  smoke: 0.00, closesField: false, brief: 'Sun-baked walls pump 900 ft/min lift.' },
  { id: 'smoke',   name: 'Smoke Front',    windKt: 12, gust: 0.45, thermalFtMin: 500,  smoke: 0.75, closesField: true,  brief: 'Wildfire smoke may close Redwall Strip — divert or push.' },
];

// ---- Sorties: 14 contracts down the canyon, 57 objectives total ----------
// Objective kinds: ring (fly through), scoop (fill tank on the river),
// drop (water on a fire), deliver (low pass over a camp), photo (close pass
// by a landmark), land (graded landing on a strip).
// x: lateral metres from canyon centre · altFt: target altitude · z: metres
// along the course (filled in by layoutSortie in game.js from spacing).
function sortie(name, front, pay, brief, objectives) {
  return { name, front, pay, brief, objectives };
}
function ring(label, x, altFt)    { return { kind: 'ring',    label, x, altFt }; }
function scoop(label)             { return { kind: 'scoop',   label, x: 0, altFt: 40 }; }
function drop(label, x)            { return { kind: 'drop',    label, x, altFt: 260 }; }
function deliver(label, x)         { return { kind: 'deliver', label, x, altFt: 180 }; }
function photo(label, x, altFt)    { return { kind: 'photo',   label, x, altFt }; }
function land(label, x)            { return { kind: 'land',    label, x, altFt: 0 }; }

export const SORTIES = [
  sortie('First Light Mail', 'calm', 420, 'Carry the dawn mailbag through the gate rings and set her down soft.',
    [ring('Mail gate ring', 0, 650), ring('Sister spire ring', -70, 820), land('Land at Coyote Strip', 40)]),
  sortie('River Lesson', 'calm', 520, 'Skim the teal river, fill the tank, douse the campfire before it spreads.',
    [scoop('Scoop a full tank'), drop('Douse the campfire', 90), land('Land at Coyote Strip', 40)]),
  sortie('Crosswind Post', 'cross', 640, 'The wall wind is up. Deliver to the cliff camp and crab her home.',
    [ring('Wind gate ring', 60, 900), deliver('Drop mail at cliff camp', -110), land('Crosswind landing', 40)]),
  sortie('Ember Watch', 'thermal', 720, 'Ride the thermals, photograph the burn scar, then knock down the flare-up.',
    [photo('Photograph the burn scar', 120, 1100), scoop('Scoop on the bend'), drop('Douse the flare-up', -80), land('Land at Heron Strip', -50)]),
  sortie('Dust Devil Alley', 'devil', 840, 'Dust columns are spinning off the floor. Thread them, deliver, land.',
    [ring('Devil gate ring', -40, 750), ring('High gate ring', 80, 1150), deliver('Supply drop: survey crew', 100), land('Land at Heron Strip', -50)]),
  sortie('Two Fires', 'cross', 980, 'Two brush fires, one tank at a time. Scoop, drop, scoop, drop.',
    [scoop('Scoop a full tank'), drop('Douse the north fire', 110), scoop('Scoop again'), drop('Douse the south fire', -110), land('Land at Coyote Strip', 40)]),
  sortie('Thermal Highway', 'thermal', 1050, 'Climb the sun wall on rising air alone, then dive the mail home.',
    [ring('Thermal gate ring', 130, 1500), photo('Photograph the arch', -130, 1300), deliver('Mail drop: rim station', 0), land('Land at Rim Strip', 0)]),
  sortie('Smoke on the Water', 'smoke', 1200, 'Smoke is rolling down-canyon. Work the fire line before the strip closes.',
    [scoop('Scoop under the smoke'), drop('Hit the fire line', 70), ring('Smoke gate ring', 0, 950), land('Land before closure', 40)]),
  sortie('Nightfall Relay', 'cross', 1300, 'Last light relay: three rings in the gloaming, one careful landing.',
    [ring('Dusk ring one', -90, 800), ring('Dusk ring two', 90, 1000), ring('Dusk ring three', 0, 700), land('Dusk landing', -50)]),
  sortie('The Long Bend', 'devil', 1450, 'The longest reach of river. Devils, a rescue drop, and a short strip.',
    [deliver('Rescue drop: stranded rafters', -60), scoop('Scoop the long bend'), drop('Douse the raft camp fire', 60), land('Short-strip landing', 90)]),
  sortie('Crown of Fire', 'smoke', 1650, 'The crown fire is crowning. Two heavy drops or the rim station burns.',
    [scoop('Scoop a heavy load'), drop('Crown drop one', -100), scoop('Scoop again'), drop('Crown drop two', 100), land('Land at Rim Strip', 0)]),
  sortie('Storm Runner', 'devil', 1800, 'A dust storm is chasing you home. Outrun it through the gates.',
    [ring('Storm gate one', 70, 900), ring('Storm gate two', -70, 1200), deliver('Emergency drop: clinic', 0), land('Storm landing', 40)]),
  sortie('The Whole River', 'thermal', 2100, 'Every skill at once: rings, thermals, scoop, drop, photo, land.',
    [ring('River gate ring', 0, 850), scoop('Scoop mid-river'), drop('Douse the island fire', -40), photo('Photograph the falls', 130, 1000), land('Land at Heron Strip', -50)]),
  sortie('Redwall Crown', 'smoke', 2600, 'The final contract. Save the town strip, then land through the smoke.',
    [scoop('Final scoop'), drop('Save the town edge', 80), ring('Crown gate ring', 0, 1100), deliver('Final mail drop', -80), land('Land at Redwall Strip', 0)]),
];

// ---- Refits: 36 purchasable upgrades, each with a numeric effect ----------
// stat keys are applied in effectiveStats() in game.js:
// power, tank, fuel, armor, handling, scoop, dropRadius, gear, drag, repair
export const REFITS = [
  ['engine-1', 'Tuned Carburettor', 'power', 0.06, 180], ['engine-2', 'Turbocharger', 'power', 0.10, 420],
  ['engine-3', 'Racing Propeller', 'power', 0.08, 650], ['engine-4', 'Water Injection', 'power', 0.12, 980],
  ['tank-1', 'Baffled Tank', 'tank', 250, 200], ['tank-2', 'Belly Tank XL', 'tank', 500, 480],
  ['tank-3', 'Wing Tanks', 'tank', 750, 820], ['tank-4', 'Crown Tank', 'tank', 1100, 1400],
  ['fuel-1', 'Long-Range Bladder', 'fuel', 60, 190], ['fuel-2', 'Tip Tanks', 'fuel', 110, 450],
  ['fuel-3', 'Ferry Tank', 'fuel', 180, 780], ['fuel-4', 'Endurance Kit', 'fuel', 260, 1250],
  ['armor-1', 'Canvas Patches', 'armor', 0.08, 160], ['armor-2', 'Steel Belly Plate', 'armor', 0.14, 400],
  ['armor-3', 'Armoured Cowling', 'armor', 0.18, 720], ['armor-4', 'Titanium Spar', 'armor', 0.26, 1300],
  ['ctrl-1', 'Balanced Ailerons', 'handling', 0.07, 170], ['ctrl-2', 'Servo Tabs', 'handling', 0.10, 410],
  ['ctrl-3', 'Vortex Generators', 'handling', 0.12, 700], ['ctrl-4', 'Fly-by-Cable Pro', 'handling', 0.16, 1150],
  ['scoop-1', 'Wide Scoop Mouth', 'scoop', 90, 210], ['scoop-2', 'Ram Scoop', 'scoop', 160, 500],
  ['scoop-3', 'Twin Scoops', 'scoop', 240, 860], ['scoop-4', 'River Vacuum', 'scoop', 360, 1450],
  ['drop-1', 'Spread Doors', 'dropRadius', 8, 200], ['drop-2', 'Foam Additive', 'dropRadius', 12, 470],
  ['drop-3', 'Retardant Mix', 'dropRadius', 16, 800], ['drop-4', 'Precision Gates', 'dropRadius', 22, 1350],
  ['gear-1', 'Tundra Tyres', 'gear', 0.25, 180], ['gear-2', 'Long-Stroke Oleo', 'gear', 0.35, 440],
  ['gear-3', 'Skid Plates', 'gear', 0.45, 760], ['gear-4', 'Carrier Gear', 'gear', 0.60, 1280],
  ['drag-1', 'Wheel Spats', 'drag', 0.05, 190], ['drag-2', 'Polished Skin', 'drag', 0.07, 430],
  ['drag-3', 'Flush Rivets', 'drag', 0.09, 740], ['drag-4', 'Laminar Wing', 'drag', 0.12, 1220],
].map(([id, name, stat, amount, price]) => ({ id, name, stat, amount, price }));

// ---- Feats: 36 achievements checked against career counters ---------------
// check keys are evaluated in checkFeats() in game.js.
export const FEATS = [
  ['first-flight', 'First Flight', 'Complete any sortie'], ['ring-runner', 'Ring Runner', 'Fly through 5 rings'],
  ['ring-ace', 'Ring Ace', 'Fly through 25 rings'], ['scoop-hand', 'Scoop Hand', 'Scoop 3 tanks'],
  ['river-rat', 'River Rat', 'Scoop 15 tanks'], ['firehand', 'Firehand', 'Douse 3 fires'],
  ['firebreaker', 'Firebreaker', 'Douse 15 fires'], ['mailman', 'Mail Runner', 'Make 5 deliveries'],
  ['postmaster', 'Postmaster', 'Make 15 deliveries'], ['shutterbug', 'Shutterbug', 'Take 4 photographs'],
  ['greased', 'Greased It', 'Earn an S-grade landing'], ['smooth', 'Smooth Operator', 'Earn 5 A-or-better landings'],
  ['hardy', 'Hardy', 'Survive a C-grade landing'], ['thermal-rider', 'Thermal Rider', 'Gain 2,000 ft in thermals'],
  ['high-flyer', 'High Flyer', 'Reach 3,500 ft'], ['low-rider', 'Low Rider', 'Scoop below 30 ft'],
  ['speedster', 'Speedster', 'Exceed 160 kt'], ['slow-boat', 'Slow Boat', 'Land below 62 kt'],
  ['crosswind-pro', 'Crosswind Pro', 'Land in the Crosswind Wall'], ['devil-dancer', 'Devil Dancer', 'Finish Dust Devil Alley'],
  ['smoke-jumper', 'Smoke Jumper', 'Finish a Smoke Front sortie'], ['diverted', 'Wise Divert', 'Divert to the alternate strip'],
  ['pushed', 'Pushed Through', 'Land at a smoke-closed field'], ['frugal', 'Frugal', 'Finish with 40% fuel left'],
  ['on-fumes', 'On Fumes', 'Finish with under 8% fuel'], ['rich', 'Canyon Rich', 'Hold 5,000 credits'],
  ['collector', 'Collector', 'Own 3 aircraft'], ['fleet', 'Full Fleet', 'Own all 6 aircraft'],
  ['tinkerer', 'Tinkerer', 'Buy 6 refits'], ['master-rigger', 'Master Rigger', 'Buy 20 refits'],
  ['halfway', 'Halfway Home', 'Complete 7 sorties'], ['crowned', 'Redwall Crowned', 'Complete all 14 sorties'],
  ['untouched', 'Untouched', 'Finish a sortie with no damage'], ['scarred', 'Scarred', 'Finish with heavy damage'],
  ['night-owl', 'Night Owl', 'Finish Nightfall Relay'], ['crown-fire', 'Crown Breaker', 'Finish Crown of Fire'],
].map(([id, name, desc]) => ({ id, name, desc }));

// ---- Place names used by the radio log and minimap -------------------------
export const STRIPS = [
  { name: 'Redwall Strip', x: 0 }, { name: 'Coyote Strip', x: 40 },
  { name: 'Heron Strip', x: -50 }, { name: 'Rim Strip', x: 0 },
];
