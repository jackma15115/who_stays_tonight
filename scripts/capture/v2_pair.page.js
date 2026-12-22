// In the page of each of the two (v2_pair.mjs): what is seen there, in seats of the match, so that two pages can be compared.
(() => {
  const m = window.__match;
  const seat = (k) => (k < 0 ? -1 : (m.mySeat + k) % 4);
  // when each thing was shown, by the clock on the wall
  const seen = (window.__seen = window.__seen ?? []);
  if (!m.events.watched) {
    m.events.watched = true;
    m.events.push = function push(...list) {
      for (const { kind, seat: k, info } of list) seen.push({ wall: Date.now(), kind, seat: seat(k), info: kind === 'pick' ? String(seat(Number(info))) : info?.replace(/ on (\d)/, (_, on) => ` on ${seat(Number(on))}`) });
      return Array.prototype.push.apply(this, list);
    };
    // (what is said, also by the AI players: over whose head, and when)
    const talk = window.__talk;
    const show = talk.show;
    talk.show = (message, fresh) => { if (fresh) seen.push({ wall: Date.now(), kind: 'says', seat: message.seat, info: message.key ?? message.text }); show(message, fresh); };
  }
  /** Whose eyes the point is at that somebody looks at (a seat of the match), or 'cards', or null. */
  const looksAt = (k) => {
    const { performers, eyesAt } = m.table;
    const { gaze } = performers[k].puppet;
    let best = null;
    eyesAt.forEach((eyes, j) => { if (j !== k) { const far = eyes.distanceTo(gaze); if (far < 0.22 && (!best || far < best.far)) best = { far, j }; } });
    return best ? seat(best.j) : performers[k].onCards ? 'cards' : null;
  };
  // (a card's face looks along its own z; the player's own cards are known to them while they still lie face down)
  const faceUp = (card) => card.matrixWorld.elements[9] > 0.5 && card.userData.face !== 'hidden';
  /** Which way the head is turned, from straight ahead (degrees, to their left). */
  const headTurn = (k) => { const { gaze } = m.table.performers[k].puppet; const p = m.table.characters[k].root.worldToLocal(gaze.clone()); return Math.round((Math.atan2(p.x, p.z) * 180) / Math.PI); };
  window.__sees = () => {
    const { table, state, screens } = m;
    if (!table || !state) return null;
    const seats = [];
    for (let k = 0; k < 4; k += 1) {
      const performer = table.performers[k];
      seats[seat(k)] = {
        cards: table.fans[k].cards.length,
        read: k ? table.fans[k].cards.filter((card) => card.userData.face !== 'hidden').length : 0,
        up: performer.holdingCards,
        phone: performer.holdingPhone,
        screen: screens[k]?.kind ?? null,
        there: table.characters[k].root.visible,
        looks: looksAt(k),
        turn: headTurn(k),
        busy: performer.acting,
        name: m.nameAt(k),
      };
    }
    return {
      phase: state.phase, round: state.round, target: state.targetCard, turn: state.turnSeat, alive: state.seats.map((one) => one.alive).join(),
      played: table.played.length, open: table.played.filter(faceUp).map((card) => card.userData.face).sort().join(),
      seats, status: m.status.hidden ? '' : m.status.innerText.replace(/\s+/g, ' '), note: m.note.hidden ? '' : m.noteText.textContent, me: m.mySeat, view: Math.round((m.stage.look.yaw * 180) / Math.PI),
      wall: m.stage.clock, asked: Date.now(),
    };
  };
})();
