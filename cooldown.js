// The stretch after a workout: which moves, in which order and for how long. Plain rules, tested with cooldown.test.js.
// Every session opens the front of the hips, strengthens the hips and works on posture; the rest goes to the muscles just trained.
// Holds are 30 seconds a side: the ACSM asks for 10 to 30 and Mayo Clinic for about 30, done after training, without bouncing.
// The hip strength moves follow the AAOS hip program and University of Iowa Health Care's hip sheet.

// img: photos in free-exercise-db. Two photos means it moves; one means you hold it. side: done once for each side.
// at: where your body is, so a session goes from standing to kneeling to the floor once. m: muscles it stretches.
// no: sore joints that rule it out.
const MOVES = {
  calf: { n: 'Calf stretch', img: 'Calf_Stretch_Hands_Against_Wall', p: [0], side: 1, at: 'stand', m: ['calves'], cue: 'Hands on a wall, back heel down. Lean in slowly.' },
  lat: { n: 'Wall lat stretch', img: 'One_Arm_Against_Wall', p: [0], side: 1, at: 'stand', m: ['lats'], no: ['shoulder'], cue: 'Arm up against the wall. Lean in and open up your side.' },
  upback: { n: 'Upper back reach', img: 'Upper_Back_Stretch', p: [1], at: 'stand', m: ['middle back', 'traps'], cue: 'Clasp your hands, round your shoulders and reach forward.' },
  shoulder: { n: 'Cross-body shoulder', img: 'Shoulder_Stretch', p: [1], side: 1, at: 'stand', m: ['shoulders'], no: ['shoulder'], cue: 'Pull the arm across your chest. Keep that shoulder down.' },
  tri: { n: 'Overhead triceps', img: 'Triceps_Stretch', p: [1], side: 1, at: 'stand', m: ['triceps'], no: ['shoulder', 'elbow'], cue: 'Hand behind your head. Ease the elbow back with the other hand.' },
  chest: { n: 'Chest opener', img: 'Standing_Biceps_Stretch', p: [1], at: 'stand', m: ['chest', 'biceps'], no: ['shoulder'], cue: 'Clasp your hands behind you, straighten your arms, lift a little.' },
  quad: { n: 'Side-lying quad', img: 'On_Your_Side_Quad_Stretch', p: [1], side: 1, at: 'floor', m: ['quadriceps'], no: ['knee'], cue: 'Hold your top foot behind you. Press that hip forward.' },
  ham: { n: 'Lying hamstring', img: '90_90_Hamstring', p: [1], side: 1, at: 'floor', m: ['hamstrings'], cue: 'Hold behind your thigh. Straighten the leg until it pulls.' },
  glute: { n: 'Figure four', img: 'Ankle_On_The_Knee', p: [1], side: 1, at: 'floor', m: ['glutes', 'abductors'], cue: 'Ankle over the other knee. Pull both legs toward you.' },
  groin: { n: 'Seated groin', img: 'Groin_and_Back_Stretch', p: [1], at: 'floor', m: ['adductors'], cue: 'Feet together, knees wide. Fold forward slowly.' },
  forearm: { n: 'Forearm stretch', img: 'Kneeling_Forearm_Stretch', p: [1], at: 'kneel', m: ['forearms'], no: ['wrist', 'elbow', 'knee'], cue: 'Palms flat, fingers toward your knees. Lean back gently.' },

  hipflex: { n: 'Hip flexor lunge', img: 'Kneeling_Hip_Flexor', p: [0], side: 1, at: 'kneel', no: ['knee'], cue: 'Back knee down, hips tucked under. Shift forward slowly.' },
  lunge: { n: 'Long lunge', img: 'Worlds_Greatest_Stretch', p: [1], side: 1, at: 'kneel', no: ['knee', 'back'], cue: 'Step into a long lunge. Lower your elbow toward your front foot.' },
  cat: { n: 'Cat stretch', img: 'Cat_Stretch', p: [0, 1], at: 'kneel', m: ['lower back', 'abdominals'], no: ['wrist', 'knee'], cue: 'Round your back up, then let it sink. Breathe slowly.' },
  child: { n: "Child's pose", img: 'Childs_Pose', p: [0], at: 'end', no: ['knee'], cue: 'Sit back on your heels, reach forward and breathe.' },

  bridge: { n: 'Glute bridge', img: 'Butt_Lift_Bridge', p: [0, 1], at: 'floor', sec: 40, cue: 'Push through your heels and lift. Squeeze for 5 seconds, lower slowly.' },
  raise: { n: 'Side leg raise', img: 'Side_Leg_Raises', p: [0, 1], side: 1, at: 'stand', sec: 20, cue: 'Hold on to something. Lift the leg out slowly, without leaning.' },
  circle: { n: 'Hip circles', img: 'Hip_Circles_prone', p: [0, 1], side: 1, at: 'kneel', sec: 20, no: ['wrist', 'knee'], cue: 'On all fours, draw slow circles with your knee. Keep your back still.' },
  superman: { n: 'Superman', img: 'Superman', p: [0, 1], at: 'floor', no: ['shoulder', 'back'], cue: 'Lift your chest, arms and legs a little. Hold 3 seconds, then lower.' },
};
const HOLD = 30, COOL_MINS = [5, 7, 10];
const NEW_MOVE = 8, SWITCH = 5; // seconds to get into position
const HIP_WORK = ['bridge', 'raise', 'circle'], SPOT = ['stand', 'kneel', 'floor', 'end'];
const moveSec = k => { const m = MOVES[k], s = m.sec || HOLD; return NEW_MOVE + s + (m.side ? SWITCH + s : 0) };

// What a workout trained, most sets first. Stretches and cardio in it don't count.
function trained(ex, find) {
  const c = {};
  for (const x of ex) {
    if (/sec|min/.test(x.t?.r || '')) continue;
    for (const m of find(x.id)?.m || []) c[m] = (c[m] || 0) + (x.sets?.length || 0);
  }
  return Object.keys(c).filter(m => c[m]).sort((a, b) => c[b] - c[a]);
}

/**
 * The moves for a stretch of about `min` minutes, in the order to do them.
 * muscles: from trained(). sore: joints from say.js. done: library ids already stretched in the workout.
 * turn: how many of these you've done, so the hip strength move changes from one workout to the next.
 */
function coolPlan({ muscles = [], min = 7, sore = [], done = [], turn = 0 }) {
  const forM = [...new Set(muscles.map(m => Object.keys(MOVES).find(k => MOVES[k].m?.includes(m))).filter(Boolean))];
  const ok = k => !MOVES[k].no?.some(j => sore.includes(j)) && !done.includes(MOVES[k].img);
  const hips = HIP_WORK.map((_, i) => HIP_WORK[(turn + i) % HIP_WORK.length]).filter(ok), [a, b, c, d, ...more] = forM.filter(ok);
  const want = ['hipflex', a, hips[0], ok('superman') ? 'superman' : 'upback', b, c, 'child', hips[1], d, 'chest', 'cat', ...more, 'lunge', 'glute', 'ham', 'lat', 'upback', 'groin', 'calf', 'quad'];
  const out = [];
  let left = min * 60 + 10; // a few seconds over is fine
  for (const k of want) {
    if (!k || out.includes(k) || !ok(k) || moveSec(k) > left) continue;
    out.push(k); left -= moveSec(k);
  }
  return out.sort((x, y) => SPOT.indexOf(MOVES[x].at) - SPOT.indexOf(MOVES[y].at));
}
// The same moves one hold at a time, for the clock. ready: seconds to get into position first.
const coolSteps = ks => ks.flatMap(k => {
  const sec = MOVES[k].sec || HOLD;
  return MOVES[k].side ? [{ k, side: 'First', ready: NEW_MOVE, sec }, { k, side: 'Other', ready: SWITCH, sec }] : [{ k, ready: NEW_MOVE, sec }];
});
const coolTotal = ks => ks.reduce((n, k) => n + moveSec(k), 0);

if (typeof module !== 'undefined') module.exports = { MOVES, COOL_MINS, HIP_WORK, trained, coolPlan, coolSteps, coolTotal };
