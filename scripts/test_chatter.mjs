// The rules for the bubbles over the others' heads (client/src/stage/game/chatter.ts), fed with lines at given times.
//   node scripts/test_chatter.mjs
import assert from 'node:assert/strict';
import { Chatter, CHATTER, GAP, MUTTER, PERSON, POINTED, rankOf, UP_MS } from '../client/src/stage/game/chatter.ts';

let failed = 0;
const check = (name, test) => {
  try {
    test();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${error.message.split('\n')[0]}`);
  }
};
/** the others' bubbles up at that time, people's left out */
const others = (gate, at) => gate.read(at).up.filter((bubble) => bubble.rank !== PERSON);

check('three AI lines at once: one comes up, the others are dropped', () => {
  const gate = new Chatter();
  assert.equal(gate.claim('a', 1, CHATTER, 0), true);
  assert.equal(gate.claim('b', 2, CHATTER, 0), false);
  assert.equal(gate.claim('c', 3, POINTED, 10), false);
  assert.equal(others(gate, 20).length, 1);
});

check('what a person types always comes up, even over an AI line, a word of help or a decision', () => {
  const gate = new Chatter();
  gate.claim('a', 1, CHATTER, 0);
  assert.equal(gate.claim('p1', 2, PERSON, 100), true);
  gate.tip('up');
  assert.equal(gate.claim('p2', 2, PERSON, 200), true);
  gate.tip('none');
  gate.deciding('turn');
  assert.equal(gate.claim('p3', 2, PERSON, 300), true);
  assert.equal(gate.read(300).up.filter((bubble) => bubble.rank === PERSON).length, 3);
});

check(`a quiet of ${GAP} ms between two bubbles`, () => {
  const gate = new Chatter();
  gate.claim('a', 1, CHATTER, 0);
  assert.equal(gate.claim('b', 2, POINTED, UP_MS + 100), false);
  assert.equal(gate.when(POINTED, UP_MS + 100), UP_MS + GAP);
  assert.equal(gate.claim('c', 2, POINTED, UP_MS + GAP - 1), false);
  assert.equal(gate.claim('d', 2, POINTED, UP_MS + GAP), true);
});

check('under the breath gives way to any line at once, and waits for everything', () => {
  const gate = new Chatter();
  assert.equal(gate.claim('m', 1, MUTTER, 0, 2800), true);
  assert.equal(gate.claim('m2', 2, MUTTER, 100, 2800), false);
  assert.equal(gate.claim('x', 2, POINTED, 500), true);
  assert.equal(gate.isUp('m', 600), false);
  assert.equal(gate.count.cut, 1);
  assert.equal(others(gate, 600).length, 1);
  assert.equal(gate.claim('m3', 3, MUTTER, 500 + UP_MS + GAP - 1, 2800), false);
  assert.equal(gate.claim('m4', 3, MUTTER, 500 + UP_MS + GAP, 2800), true);
  // (small talk too)
  assert.equal(gate.claim('y', 1, CHATTER, 600 + UP_MS + GAP), true);
  assert.equal(gate.isUp('m4', 600 + UP_MS + GAP), false);
});

check('a line under the breath that ends early: the quiet after it begins then', () => {
  const gate = new Chatter();
  gate.claim('m', 1, MUTTER, 0, 2800);
  gate.end('m', 1000);
  assert.equal(gate.when(CHATTER, 1000), 1000 + GAP);
});

check('while the player decides: nothing under the breath, one line at most', () => {
  const gate = new Chatter();
  gate.deciding('round 1');
  assert.equal(gate.claim('m', 1, MUTTER, 0), false);
  assert.equal(gate.claim('a', 1, POINTED, 0), true);
  assert.equal(gate.when(CHATTER, 20000), Infinity);
  assert.equal(gate.claim('b', 2, POINTED, 20000), false);
  gate.deciding(null);
  assert.equal(gate.claim('c', 2, CHATTER, 20000), true);
  // (the next decision has its own one)
  gate.deciding('round 2');
  assert.equal(gate.claim('d', 3, CHATTER, 40000), true);
  assert.equal(gate.claim('e', 1, CHATTER, 60000), false);
});

check('a word of help that is up or waits: no new bubble but a person\'s', () => {
  const gate = new Chatter();
  gate.tip('waiting');
  assert.equal(gate.claim('a', 1, POINTED, 0), false);
  gate.tip('up');
  assert.equal(gate.claim('b', 1, CHATTER, 0), false);
  assert.equal(gate.when(POINTED, 0), Infinity);
  gate.tip('none');
  assert.equal(gate.claim('c', 1, CHATTER, 0), true);
  assert.equal(gate.busy(10), true);
  assert.equal(gate.busy(UP_MS), false);
});

check('what each line counts for', () => {
  assert.equal(rankOf('caught_2'), POINTED);
  assert.equal(rankOf('wrong_call_1'), POINTED);
  assert.equal(rankOf('phone_self_bomb_1'), POINTED);
  assert.equal(rankOf('see_fast_1'), POINTED);
  assert.equal(rankOf('turn_slow_2'), POINTED);
  assert.equal(rankOf('round_1'), CHATTER);
  assert.equal(rankOf('hour_3'), CHATTER);
  assert.equal(rankOf('to_vivian'), CHATTER);
  assert.equal(rankOf(''), CHATTER);
});

check('a busy table, 3 minutes of everything at random: never two of the others, every person up, always the quiet between', () => {
  let seed = 7;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
  const gate = new Chatter();
  const shown = [];
  let people = 0;
  for (let at = 0; at < 180000; at += 50 + Math.floor(random() * 400)) {
    const roll = random();
    const rank = roll < 0.004 ? PERSON : roll < 0.3 ? MUTTER : roll < 0.6 ? POINTED : CHATTER;
    if (random() < 0.05) gate.deciding(random() < 0.5 ? null : `d${Math.floor(at / 20000)}`);
    if (random() < 0.01) gate.tip(random() < 0.7 ? 'none' : random() < 0.5 ? 'waiting' : 'up');
    const id = `${rank} ${at}`;
    const ms = rank === MUTTER ? 2800 : UP_MS;
    if (rank === PERSON) people += 1;
    const ok = gate.claim(id, 1 + Math.floor(random() * 3), rank, at, ms);
    if (rank === PERSON) assert.ok(ok, `${id}: a person's was held back`);
    else if (ok) {
      // (whatever came up before is down, a quiet ago; or it was a line under the breath, and this one cut it short)
      for (const before of shown) {
        if (before.end > at) {
          assert.ok(before.rank === MUTTER && rank > MUTTER, `${id} came up beside ${before.id}`);
          Object.assign(before, { end: at, cut: true });
        } else if (!before.cut) assert.ok(at >= before.end + GAP, `${id} only ${at - before.end} ms after ${before.id}`);
      }
      shown.push({ id, rank, end: at + ms, cut: false });
    }
    assert.ok(others(gate, at).length <= 1, `two of the others up at ${at}`);
  }
  assert.ok(people > 0 && shown.length > 0);
  console.log(`     ${shown.length} of the others' bubbles in 3 minutes, ${people} people's, ${gate.count.dropped} dropped, ${gate.count.cut} cut short`);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
