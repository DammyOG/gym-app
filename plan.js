// Recommended plans: you pick a split that fits your training days, each day is a list of
// movement patterns, and each pattern resolves to an exercise for your equipment and history.

// [full gym, dumbbells only, bodyweight]; null = no good option, so the slot is skipped.
const PATTERNS = {
  squat:    ['Barbell_Squat', 'Dumbbell_Squat', 'Bodyweight_Squat'],
  hack:     ['Hack_Squat', 'Goblet_Squat', 'Split_Squats'],
  hinge:    ['Romanian_Deadlift', 'Stiff-Legged_Dumbbell_Deadlift', 'Single_Leg_Glute_Bridge'],
  dead:     ['Barbell_Deadlift', 'Stiff-Legged_Dumbbell_Deadlift', 'Single_Leg_Glute_Bridge'],
  press:    ['Barbell_Bench_Press_-_Medium_Grip', 'Dumbbell_Bench_Press', 'Pushups'],
  incline:  ['Incline_Dumbbell_Press', 'Incline_Dumbbell_Press', 'Decline_Push-Up'],
  chestdip: ['Dips_-_Chest_Version', 'Close-Grip_Dumbbell_Press', 'Dips_-_Triceps_Version'],
  ohp:      ['Standing_Military_Press', 'Standing_Dumbbell_Press', 'Push-Ups_With_Feet_Elevated'],
  arnold:   ['Arnold_Dumbbell_Press', 'Arnold_Dumbbell_Press', 'Handstand_Push-Ups'],
  row:      ['Bent_Over_Barbell_Row', 'One-Arm_Dumbbell_Row', 'Inverted_Row'],
  cablerow: ['Seated_Cable_Rows', 'Bent_Over_Two-Dumbbell_Row_With_Palms_In', 'Inverted_Row'],
  pulldown: ['Wide-Grip_Lat_Pulldown', 'Bent_Over_Two-Dumbbell_Row_With_Palms_In', 'Pullups'],
  pullover: ['Straight-Arm_Pulldown', 'Straight-Arm_Dumbbell_Pullover', null],
  legpress: ['Leg_Press', 'Dumbbell_Step_Ups', 'Split_Squats'],
  lunge:    ['Barbell_Walking_Lunge', 'Dumbbell_Lunges', 'Bodyweight_Walking_Lunge'],
  quad:     ['Leg_Extensions', 'Dumbbell_Step_Ups', 'Split_Squats'],
  ham:      ['Lying_Leg_Curls', 'Stiff-Legged_Dumbbell_Deadlift', 'Single_Leg_Glute_Bridge'],
  glute:    ['Barbell_Hip_Thrust', 'Single_Leg_Glute_Bridge', 'Single_Leg_Glute_Bridge'],
  calf:     ['Standing_Calf_Raises', 'Standing_Dumbbell_Calf_Raise', null],
  lateral:  ['Side_Lateral_Raise', 'Side_Lateral_Raise', null],
  front:    ['Front_Dumbbell_Raise', 'Front_Dumbbell_Raise', null],
  rear:     ['Face_Pull', 'Reverse_Flyes', null],
  shrug:    ['Barbell_Shrug', 'Dumbbell_Shrug', null],
  fly:      ['Cable_Crossover', 'Dumbbell_Flyes', 'Pushups'],
  curl:     ['Barbell_Curl', 'Dumbbell_Bicep_Curl', 'Chin-Up'],
  hammer:   ['Alternate_Hammer_Curl', 'Alternate_Hammer_Curl', 'Chin-Up'],
  preacher: ['Preacher_Curl', 'Concentration_Curls', null],
  tri:      ['Triceps_Pushdown', 'Lying_Dumbbell_Tricep_Extension', 'Bench_Dips'],
  skull:    ['EZ-Bar_Skullcrusher', 'Standing_Dumbbell_Triceps_Extension', 'Dips_-_Triceps_Version'],
  ohtri:    ['Cable_Rope_Overhead_Triceps_Extension', 'Standing_Dumbbell_Triceps_Extension', 'Push-Ups_-_Close_Triceps_Position'],
  core:     ['Hanging_Leg_Raise', 'Crunches', 'Plank'],
};
// More exercises that do the same job, in the same [gym, dumbbells, bodyweight] order.
// Rep uses them when you've already been doing one, and offers them when you swap an exercise.
const ALTS = {
  squat:    [['Smith_Machine_Squat'], ['Goblet_Squat'], ['Split_Squats']],
  hinge:    [['Good_Morning'], ['Kettlebell_One-Legged_Deadlift'], ['Superman']],
  dead:     [['Sumo_Deadlift', 'Rack_Pulls'], [], []],
  press:    [['Machine_Bench_Press', 'Smith_Machine_Bench_Press'], ['Dumbbell_Floor_Press'], ['Incline_Push-Up']],
  incline:  [['Barbell_Incline_Bench_Press_-_Medium_Grip', 'Smith_Machine_Incline_Bench_Press'], ['Hammer_Grip_Incline_DB_Bench_Press'], ['Push-Ups_With_Feet_Elevated']],
  chestdip: [[], ['Close-Grip_Push-Up_off_of_a_Dumbbell'], ['Bench_Dips', 'Push-Ups_-_Close_Triceps_Position']],
  ohp:      [['Machine_Shoulder_Military_Press', 'Smith_Machine_Overhead_Shoulder_Press'], ['Dumbbell_Shoulder_Press', 'Seated_Dumbbell_Press'], []],
  arnold:   [[], ['Kettlebell_Arnold_Press'], []],
  row:      [['T-Bar_Row_with_Handle', 'Smith_Machine_Bent_Over_Row'], ['Dumbbell_Incline_Row', 'Bent_Over_Two-Dumbbell_Row'], ['Superman']],
  cablerow: [['Lying_T-Bar_Row'], ['One-Arm_Dumbbell_Row'], []],
  pulldown: [['Close-Grip_Front_Lat_Pulldown', 'Pullups'], [], ['Chin-Up']],
  legpress: [['Hack_Squat'], ['Goblet_Squat'], []],
  lunge:    [['Barbell_Lunge'], [], ['Split_Squats']],
  quad:     [['Smith_Single-Leg_Split_Squat'], [], []],
  ham:      [['Seated_Leg_Curl', 'Glute_Ham_Raise'], [], ['Butt_Lift_Bridge']],
  glute:    [['One-Legged_Cable_Kickback'], [], ['Glute_Kickback']],
  calf:     [['Seated_Calf_Raise', 'Calf_Press_On_The_Leg_Press_Machine'], [], []],
  lateral:  [[], ['Side_Laterals_to_Front_Raise'], []],
  rear:     [['Reverse_Machine_Flyes'], ['Reverse_Flyes_With_External_Rotation', 'Seated_Bent-Over_Rear_Delt_Raise'], []],
  shrug:    [['Cable_Shrugs'], [], []],
  fly:      [['Butterfly', 'Flat_Bench_Cable_Flyes'], [], []],
  curl:     [['EZ-Bar_Curl', 'Preacher_Curl'], ['Dumbbell_Alternate_Bicep_Curl', 'Concentration_Curls'], []],
  hammer:   [['Cable_Hammer_Curls_-_Rope_Attachment'], ['Cross_Body_Hammer_Curl'], []],
  tri:      [['Cable_Rope_Overhead_Triceps_Extension'], ['Tricep_Dumbbell_Kickback'], ['Push-Ups_-_Close_Triceps_Position']],
  skull:    [[], [], ['Push-Ups_-_Close_Triceps_Position', 'Bench_Dips']],
  core:     [['Cable_Crunch', 'Ab_Roller'], ['Russian_Twist'], ['Dead_Bug']],
};
const COMPOUND = new Set(['squat', 'hack', 'hinge', 'dead', 'press', 'incline', 'chestdip', 'ohp', 'arnold', 'row', 'cablerow', 'pulldown', 'legpress', 'lunge', 'glute']);
const EQ = { gym: 0, db: 1, bw: 2 };

// Gear beyond dumbbells that an exercise needs. At home you tell Rep what you have (kit);
// a full gym has all of it. '' = the instructions mention a bench, but a chair or couch works.
// Dip bars aren't something people have at home, so dips only show up for a full gym.
const KIT = ['bench', 'incline', 'bar'];
const NEEDS = {
  Dumbbell_Bench_Press: 'bench', 'Close-Grip_Dumbbell_Press': 'bench', 'One-Arm_Dumbbell_Row': 'bench',
  'Straight-Arm_Dumbbell_Pullover': 'bench', Dumbbell_Flyes: 'bench', Lying_Dumbbell_Tricep_Extension: 'bench',
  Bent_Over_Dumbbell_Rear_Delt_Raise_With_Head_On_Bench: 'bench', Lying_Rear_Delt_Raise: 'bench', 'Lying_One-Arm_Lateral_Raise': 'bench',
  Incline_Dumbbell_Press: 'incline', Hammer_Grip_Incline_DB_Bench_Press: 'incline', Dumbbell_Incline_Row: 'incline',
  Reverse_Flyes: 'incline', Reverse_Flyes_With_External_Rotation: 'incline', Incline_Dumbbell_Curl: 'incline',
  Dumbbell_Lying_Rear_Lateral_Raise: 'incline', 'Dumbbell_Lying_One-Arm_Rear_Lateral_Raise': 'incline',
  Pullups: 'bar', 'Chin-Up': 'bar', Inverted_Row: 'bar', Hanging_Leg_Raise: 'bar',
  'Dips_-_Chest_Version': 'dip', 'Dips_-_Triceps_Version': 'dip',
  // A chair, couch or wall does the job.
  'Incline_Push-Up': '', 'Decline_Push-Up': '', 'Push-Ups_With_Feet_Elevated': '', Bench_Dips: '', Concentration_Curls: '',
  Dumbbell_Shoulder_Press: '', Seated_Dumbbell_Press: '', Arnold_Dumbbell_Press: '', 'Seated_Bent-Over_Rear_Delt_Raise': '',
  'Dumbbell_One-Arm_Shoulder_Press': '', 'Handstand_Push-Ups': '', Crunches: '', Dumbbell_Step_Ups: '',
};
// What an exercise needs: the list above, else a guess from its instructions (for the rest of the library).
function needOf(id, steps = '') {
  if (id in NEEDS) return NEEDS[id];
  const s = Array.isArray(steps) ? steps.join(' ') : steps;
  if (/incline bench/i.test(s)) return 'incline';
  if (/parallel bars|dip(ping)? (bars|station)/i.test(s)) return 'dip';
  if (/(pull|chin)-?up bar|hang(ing)? from a bar/i.test(s)) return 'bar';
  if (/\b(flat|utility|decline|preacher|exercise) bench|lie (down )?on (a|the) bench|on a bench/i.test(s)) return 'bench';
  return '';
}
// Can you do it with this equipment? An adjustable bench also works flat.
function fits(id, equip = 'gym', kit = [], steps) {
  if (equip === 'gym') return true;
  const need = needOf(id, steps);
  return !need || kit.includes(need) || (need === 'bench' && kit.includes('incline'));
}

// Every exercise that fills a pattern with this equipment, best first. A full gym can do the
// dumbbell and bodyweight versions too, and dumbbells can do the bodyweight ones.
function options(p, equip = 'gym', kit = []) {
  const row = PATTERNS[p], alts = ALTS[p] || [[], [], []], out = [];
  for (let i = EQ[equip] ?? 0; i < 3; i++) out.push(row[i], ...alts[i]);
  return [...new Set(out.filter(Boolean))].filter(id => fits(id, equip, kit));
}

// Most important first; the exercises-per-session budget decides how many are used.
// fit: the focus extras that belong on that day (no triceps on leg day). No fit = full body, anything goes.
const UPPER_FIT = ['fly', 'cablerow', 'lateral', 'curl', 'tri', 'core'], LOWER_FIT = ['quad', 'glute', 'core'];
const DAY = {
  'Full body A': { p: ['squat', 'press', 'row', 'hinge', 'lateral', 'curl', 'core'] },
  'Full body B': { p: ['dead', 'ohp', 'pulldown', 'lunge', 'tri', 'calf', 'core'] },
  'Full body C': { p: ['legpress', 'incline', 'cablerow', 'glute', 'rear', 'hammer', 'core'] },
  'Full body D': { p: ['hack', 'arnold', 'row', 'hinge', 'fly', 'skull', 'core'] },
  'Upper A': { p: ['press', 'row', 'ohp', 'pulldown', 'lateral', 'curl', 'tri'], fit: UPPER_FIT },
  'Upper B': { p: ['incline', 'pulldown', 'cablerow', 'ohp', 'rear', 'hammer', 'tri'], fit: UPPER_FIT },
  'Upper C': { p: ['ohp', 'row', 'incline', 'pullover', 'lateral', 'preacher', 'ohtri'], fit: UPPER_FIT },
  'Lower A': { p: ['squat', 'hinge', 'quad', 'ham', 'calf', 'core'], fit: LOWER_FIT },
  'Lower B': { p: ['dead', 'legpress', 'lunge', 'glute', 'calf', 'core'], fit: LOWER_FIT },
  'Lower C': { p: ['hack', 'hinge', 'lunge', 'ham', 'glute', 'calf'], fit: LOWER_FIT },
  Push: { p: ['press', 'ohp', 'incline', 'lateral', 'tri', 'fly'], fit: ['fly', 'lateral', 'tri', 'core'] },
  Pull: { p: ['pulldown', 'row', 'hinge', 'rear', 'curl', 'hammer'], fit: ['cablerow', 'curl', 'core'] },
  Legs: { p: ['squat', 'legpress', 'ham', 'lunge', 'quad', 'calf'], fit: LOWER_FIT },
  // Push / pull: the legs ride along, quads with pushing and hamstrings with pulling.
  'Push & quads': { p: ['squat', 'press', 'ohp', 'quad', 'incline', 'lateral', 'tri', 'calf'], fit: ['fly', 'lateral', 'tri', 'quad', 'glute', 'core'] },
  'Pull & hamstrings': { p: ['dead', 'pulldown', 'row', 'ham', 'cablerow', 'curl', 'rear', 'core'], fit: ['cablerow', 'curl', 'glute', 'core'] },
  // Arnold split: chest with back, shoulders with arms, then legs.
  'Chest & back': { p: ['press', 'row', 'incline', 'pulldown', 'fly', 'cablerow', 'pullover'], fit: ['fly', 'cablerow', 'core'] },
  'Shoulders & arms': { p: ['ohp', 'curl', 'tri', 'lateral', 'hammer', 'skull', 'rear'], fit: ['lateral', 'curl', 'tri', 'core'] },
  // Bro split: one or two muscle groups a day.
  Chest: { p: ['press', 'incline', 'fly', 'chestdip', 'pullover', 'core'], fit: ['fly', 'core'] },
  Back: { p: ['pulldown', 'row', 'dead', 'cablerow', 'shrug', 'rear'], fit: ['cablerow', 'core'] },
  Shoulders: { p: ['ohp', 'lateral', 'arnold', 'rear', 'front', 'shrug', 'core'], fit: ['lateral', 'core'] },
  Arms: { p: ['curl', 'tri', 'hammer', 'skull', 'preacher', 'ohtri'], fit: ['curl', 'tri'] },
  'Chest & triceps': { p: ['press', 'incline', 'tri', 'fly', 'skull', 'chestdip'], fit: ['fly', 'tri', 'core'] },
  'Back & biceps': { p: ['pulldown', 'row', 'curl', 'cablerow', 'hammer', 'rear'], fit: ['cablerow', 'curl', 'core'] },
  'Shoulders & abs': { p: ['ohp', 'lateral', 'rear', 'arnold', 'core', 'shrug'], fit: ['lateral', 'core'] },
};
const twice = days => [...days, ...days.map(d => `${d} 2`)];

// Each split lists its days for every week length it suits. eq: the equipment it needs (none = any).
const SPLITS = {
  full: { label: 'Full body', blurb: 'Every muscle, every session. The most practice on the big lifts.',
    by: { 2: ['Full body A', 'Full body B'], 3: ['Full body A', 'Full body B', 'Full body C'], 4: ['Full body A', 'Full body B', 'Full body C', 'Full body D'] } },
  ul: { label: 'Upper / lower', blurb: 'Upper body one day, legs the next. Each muscle twice a week.',
    by: { 2: ['Upper A', 'Lower A'], 4: ['Upper A', 'Lower A', 'Upper B', 'Lower B'], 6: ['Upper A', 'Lower A', 'Upper B', 'Lower B', 'Upper C', 'Lower C'] } },
  ulf: { label: 'Upper / lower / full body', blurb: 'One of each. A good middle ground for 3 days.',
    by: { 3: ['Upper A', 'Lower A', 'Full body B'] } },
  pp: { label: 'Push / pull', blurb: 'Pressing with quads, pulling with hamstrings. Short, balanced weeks.',
    by: { 2: ['Push & quads', 'Pull & hamstrings'], 4: twice(['Push & quads', 'Pull & hamstrings']) } },
  ppl: { label: 'Push / pull / legs', blurb: 'Chest, shoulders and triceps, then back and biceps, then legs.',
    by: { 3: ['Push', 'Pull', 'Legs'], 6: twice(['Push', 'Pull', 'Legs']) } },
  ulppl: { label: 'Upper / lower + push / pull / legs', blurb: 'Two strength days, then three muscle-focused days.',
    by: { 5: ['Upper A', 'Lower A', 'Push', 'Pull', 'Legs'] } },
  arnold: { label: 'Arnold split', blurb: 'Chest and back, shoulders and arms, then legs. Lots of upper-body volume.', eq: ['gym', 'db'],
    by: { 3: ['Chest & back', 'Shoulders & arms', 'Legs'], 6: twice(['Chest & back', 'Shoulders & arms', 'Legs']) } },
  bro: { label: 'Bro split', blurb: 'One or two muscle groups a day, each hit hard once a week.', eq: ['gym', 'db'],
    by: { 4: ['Chest & triceps', 'Back & biceps', 'Legs', 'Shoulders & abs'], 5: ['Chest', 'Back', 'Shoulders', 'Legs', 'Arms'] } },
};
// What Rep suggests first for each number of days.
const BEST = { 2: 'full', 3: 'full', 4: 'ul', 5: 'ulppl', 6: 'ppl' };

// Splits that work with n days and this equipment, the suggested one first.
function splitsFor(n, equip) {
  return Object.keys(SPLITS).filter(k => SPLITS[k].by[n] && (!equip || !SPLITS[k].eq || SPLITS[k].eq.includes(equip)))
    .sort((a, b) => (b === BEST[n]) - (a === BEST[n]));
}
// The split to use: the one picked if it still fits, else the suggested one. alt is the old 3-day PPL switch.
function splitKey(n, pick, equip, alt) {
  const ok = splitsFor(n, equip);
  if (ok.includes(pick)) return pick;
  if (alt && n === 3) return 'ppl';
  return ok[0];
}

// [sets, reps] for compound (c) and accessory (a) lifts from any mix of goals.
function targets(goals, exp) {
  const g = new Set(goals);
  const c = g.has('strength') ? [4, '4–6'] : g.has('muscle') ? [3, '8–10'] : [3, '10–12'];
  const a = g.has('fatloss') ? [3, '12–15']
    : g.has('muscle') ? [3, g.has('strength') ? '8–12' : '10–12']
    : g.has('strength') ? [3, '8–10'] : [2, '12–15'];
  if (exp === 'beginner') c[0] = Math.min(c[0], 3);
  return { c, a };
}

const FOCUS = { chest: ['fly'], back: ['cablerow'], shoulders: ['lateral'], arms: ['curl', 'tri'], legs: ['quad'], glutes: ['glute'], core: ['core'] };
const MAX_FOCUS = 2; // extra exercises per day, so picking every muscle doesn't double the session

// Endurance / fat loss finisher, rotated across the week. Machines at the gym, bodyweight elsewhere.
const CARDIO = { gym: ['Rowing_Stationary', 'Bicycling_Stationary', 'Stairmaster', 'Elliptical_Trainer'], other: ['Mountain_Climbers', 'Star_Jump', 'Fast_Skipping'] };
// Mobility: a stretch for each area the day's lifts worked, first three kept.
const STRETCH = {
  squat: 'All_Fours_Quad_Stretch', hack: 'All_Fours_Quad_Stretch', legpress: 'All_Fours_Quad_Stretch', quad: 'All_Fours_Quad_Stretch', lunge: 'All_Fours_Quad_Stretch',
  hinge: 'Hamstring_Stretch', dead: 'Hamstring_Stretch', ham: 'Hamstring_Stretch', glute: 'Seated_Glute', calf: 'Calf_Stretch_Hands_Against_Wall',
  press: 'Dynamic_Chest_Stretch', incline: 'Dynamic_Chest_Stretch', fly: 'Dynamic_Chest_Stretch', chestdip: 'Dynamic_Chest_Stretch',
  ohp: 'Seated_Front_Deltoid', arnold: 'Seated_Front_Deltoid', lateral: 'Seated_Front_Deltoid', front: 'Seated_Front_Deltoid', rear: 'Seated_Front_Deltoid',
  row: 'One_Arm_Against_Wall', cablerow: 'One_Arm_Against_Wall', pulldown: 'One_Arm_Against_Wall', pullover: 'One_Arm_Against_Wall', shrug: 'One_Arm_Against_Wall',
  curl: 'Seated_Biceps', hammer: 'Seated_Biceps', preacher: 'Seated_Biceps', tri: 'Triceps_Stretch', skull: 'Triceps_Stretch', ohtri: 'Triceps_Stretch', core: 'Cat_Stretch',
};

// The exercise for a pattern: the one you've done most if you've done any (so your weights
// carry over), else the standard choice for your equipment. known: { id: times done }.
// taken: ids already in the day. avoid: ids you said felt off, used only if nothing else fits.
function choose(p, equip, known = {}, taken = new Set(), avoid = new Set(), kit = []) {
  const all = options(p, equip, kit).filter(id => !taken.has(id)), opts = all.filter(id => !avoid.has(id));
  const list = opts.length ? opts : all;
  if (!list.length) return null;
  return list.reduce((a, b) => ((known[b] || 0) > (known[a] || 0) ? b : a));
}

// goals and focus are arrays (multi-select); focus may be empty for a balanced plan.
// perDay is the whole session: lifts, stretches and cardio all share it.
// split: a key of SPLITS (falls back to the suggested one). known: { exerciseId: times done }.
// avoid: exercise ids that felt off, swapped for another that does the same job where there is one.
function buildPlan({ days, exp, goals, focus, equip, kit = [], alt, split, known = {}, avoid = [], perDay = 6 }) {
  const reps = targets(goals, exp), skip = new Set(avoid);
  const extra = [...new Set(focus.flatMap(f => FOCUS[f]))];
  // Finishers take a slot each; lifts always keep at least 3, so small sessions drop stretches first, then cardio.
  let nStretch = goals.includes('mobility') ? (perDay >= 8 ? 2 : 1) : 0;
  let nCardio = goals.includes('endurance') || goals.includes('fatloss') ? 1 : 0;
  const lifts = Math.max(3, perDay - nStretch - nCardio);
  if (lifts + nStretch + nCardio > perDay) nStretch = 0;
  if (lifts + nStretch + nCardio > perDay) nCardio = 0;

  const key = splitKey(days.length, split, equip, alt);
  return SPLITS[key].by[days.length].map((name, i) => {
    const day = DAY[name.replace(/ 2$/, '')], base = day.p;
    // Rotate through the focus list so every chosen muscle gets extra work somewhere in the week.
    const ok = extra.filter(p => !day.fit || day.fit.includes(p));
    // Focus patterns already in the day are promoted rather than added again.
    const add = [...new Set([...ok.slice(i * MAX_FOCUS % (ok.length || 1)), ...ok])].slice(0, MAX_FOCUS);
    // Priority: the day's top 3 lifts, then focus extras, then the rest of the day.
    const picked = [], taken = new Set();
    for (const p of new Set([...base.slice(0, 3), ...add, ...base.slice(3)])) {
      if (picked.length === lifts) break;
      const id = choose(p, equip, known, taken, skip, kit);
      if (id) { picked.push({ id, p }); taken.add(id) }
    }
    // Little gear (bodyweight with no bar has no rows or curls): top up with the day's extras and core work.
    for (const p of [...(day.fit || []), 'core', 'core', 'glute']) {
      if (picked.length >= 3) break;
      const id = choose(p, equip, known, taken, skip, kit);
      if (id) { picked.push({ id, p }); taken.add(id) }
    }
    picked.sort((a, b) => COMPOUND.has(b.p) - COMPOUND.has(a.p)); // big lifts first
    const ex = picked.map(({ id, p }) => {
      const [s, r] = reps[COMPOUND.has(p) ? 'c' : 'a'];
      return { id, t: { s, r: id === 'Plank' ? '30–60 sec' : r } };
    });
    for (const id of [...new Set(picked.map(x => STRETCH[x.p]))].slice(0, nStretch)) ex.push({ id, t: { s: 2, r: '30 sec' } });
    if (nCardio) {
      const list = CARDIO[equip === 'gym' ? 'gym' : 'other'];
      ex.push({ id: list[i % list.length], t: { s: 1, r: equip === 'gym' ? '10–15 min' : '3 × 40 sec' } });
    }
    return { name, days: [days[i]], ex };
  });
}

// The patterns an exercise fills, so a swap can offer the others.
const patternsOf = id => Object.keys(PATTERNS).filter(p => options(p, 'gym').includes(id));
// Patterns that work the same muscles, so a swap still has choices when your gear rules most out.
const FAMILY = [['press', 'incline', 'fly', 'chestdip'], ['row', 'cablerow', 'pulldown', 'pullover'], ['ohp', 'arnold'],
  ['lateral', 'front', 'rear'], ['curl', 'hammer', 'preacher'], ['tri', 'skull', 'ohtri'],
  ['squat', 'hack', 'legpress', 'lunge', 'quad'], ['hinge', 'dead', 'ham', 'glute'], ['calf'], ['shrug'], ['core']];
// Exercises that can replace this one with this equipment: the same movement first, then the same muscles.
function alternatives(id, equip = 'gym', kit = []) {
  const own = patternsOf(id), near = own.flatMap(p => FAMILY.find(f => f.includes(p)) || []).filter(p => !own.includes(p));
  return [...new Set([...own, ...near].flatMap(p => options(p, equip, kit)))].filter(x => x !== id);
}

const splitLabel = (n, alt, pick, equip) => SPLITS[splitKey(n, pick, equip, alt)].label;

// --- the week as a rolling queue ---
// Your days say when you train; the queue says what. Every (day, routine) pair in week order, Monday first,
// repeats forever, so a missed day pushes each workout back to the next training day instead of dropping it.
const sameRoutine = (w, r) => (w.rid ? w.rid === r.id : w.name === r.name);
const cycleOf = routines => [1, 2, 3, 4, 5, 6, 0].flatMap(wd => routines.filter(r => r.days.includes(wd)).map(r => ({ r, wd })));
// workouts: newest first. Returns the cycle and i, the slot to do next: the one after the last routine you did.
// A routine that sits on several days is placed by what you did before it (the longest run of history that fits).
function queuePos(routines, workouts) {
  const cycle = cycleOf(routines), n = cycle.length, past = [];
  for (const w of workouts) {
    const s = cycle.find(s => sameRoutine(w, s.r));
    if (s && past.push(s.r) === n) break;
  }
  let last = -1, fit = 0;
  for (let i = 0; i < n; i++) {
    let len = 0;
    while (len < past.length && cycle[((i - len) % n + n) % n].r === past[len]) len++;
    if (len > fit) { last = i; fit = len }
  }
  return { cycle, i: n ? (last + 1) % n : 0 };
}

if (typeof module !== 'undefined') module.exports = { queuePos, cycleOf, buildPlan, PATTERNS, ALTS, STRETCH, CARDIO, SPLITS, DAY, BEST, splitsFor, splitKey, options, alternatives, patternsOf, choose, fits, needOf, NEEDS, KIT };
