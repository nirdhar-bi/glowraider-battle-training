// glowraider v3, battle.training armor controller. Genuine improvement over the starter.
// Roles: gunners (mbt/apc) hold at gun range, focus-fire a shared target and kite when
// crowded; spotters (scout/drone) park on the heaviest unheld objective and fall back when
// hurt. Artillery incoming is dodged. Passability from h.rules.terrainSpeed (buildings safe).

const FP = 65536;
const FULL = 4096;

let rules, map, side, hill;
let mem = Object.create(null); // contact id -> {x,y,tick}
let unstick = Object.create(null); // unit id -> ticks left of forced reverse-turn

function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function angleTo(ax, ay, bx, by) { return Math.round((Math.atan2(by - ay, bx - ax) / (2 * Math.PI)) * FULL) & (FULL - 1); }
function angDiff(a, b) { let d = (b - a) & (FULL - 1); return d > FULL / 2 ? d - FULL : d; }
function passable(x, y) {
  const tx = Math.floor(x / FP), ty = Math.floor(y / FP);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return (rules.terrainSpeed[map.terrain[ty * map.width + tx]] ?? 0) > 0;
}

// heaviest unheld objective, weight over distance
function bestObjective(objectives, x, y) {
  let best = null, score = -1;
  for (const o of objectives || []) {
    if (o.owner === side && o.state === "held") continue;
    const s = o.weight / (1 + dist(x, y, o.x, o.y) / FP);
    if (s > score) { score = s; best = o; }
  }
  return best;
}

// shared focus target: low hp first, then objective-holders/APCs, then close, then high-value kinds
function focusTarget(alive, contacts, objectives) {
  let best = null, bs = -Infinity;
  for (const c of contacts) {
    let near = Infinity;
    for (const u of alive) { const d = dist(u.x, u.y, c.x, c.y); if (d < near) near = d; }
    const hp = (c.hpFrac ?? 65536) / 65536;
    const threat = (c.kind === "missile" || c.kind === "artillery") ? 0.4 : (c.kind === "drone" ? 0.25 : 0);
    let onPoint = 0;
    for (const o of objectives || []) { if (dist(c.x, c.y, o.x, o.y) < 6 * FP) { onPoint = 0.5; break; } }
    const apc = c.kind === "apc" ? 0.4 : 0;
    const s = (1 - hp) * 2.2 + threat + onPoint + apc + 40 / (1 + near / FP);
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}

globalThis.controller = {
  draft(h) {
    const d = h.draft;
    if (!d) return undefined;
    const pick = ["mbt", "mbt", "drone", "scout"];
    const cost = pick.reduce((c, k) => c + (d.costs[k] ?? 99), 0);
    return cost <= d.budget && pick.every(k => d.roster.includes(k)) ? pick : undefined;
  },

  hello(h) {
    rules = h.rules; map = h.map; side = h.side;
    hill = [Math.floor(map.width / 2) * FP + FP / 2, Math.floor(map.height / 2) * FP + FP / 2];
    mem = Object.create(null);
    unstick = Object.create(null);
  },

  tick(o) {
    const tick = o.tick;
    for (const c of o.contacts) mem[c.id] = { x: c.x, y: c.y, tick };
    const alive = o.units.filter(u => u.alive);
    const target = focusTarget(alive, o.contacts, o.objectives);
    const orders = [];

    for (const u of o.units) {
      if (!u.alive) continue;
      const spec = rules.units[u.kind];
      const order = { id: u.id };
      const hurt = u.hp / u.maxHp < 0.3;
      const gunner = u.kind === "mbt" || u.kind === "apc";
      const spotter = u.kind === "scout" || u.kind === "drone";

      let near = null, best = Infinity;
      for (const c of o.contacts) { const d = dist(u.x, u.y, c.x, c.y); if (d < best) { best = d; near = c; } }

      const obj = bestObjective(o.objectives, u.x, u.y);
      let goal = obj ? [obj.x, obj.y] : hill;
      let reverse = false;

      if (hurt) {
        const sp = map.spawns[side];
        goal = [sp[0] * FP + FP / 2, sp[1] * FP + FP / 2];
      } else if (gunner) {
        const R = spec.gun.maxRange;
        if (near && best < R * 0.30) { goal = [u.x * 2 - near.x, u.y * 2 - near.y]; reverse = true; }
        else if (near && best < R * 0.60) { goal = null; } // hold and shoot
        else if (obj) { goal = [obj.x, obj.y]; }
      } else if (spotter) {
        // park on the objective; fall back toward the nearest gunner when something closes
        const retreatR = u.kind === "drone" ? 12 * FP : 8 * FP;
        if (near && best < retreatR) {
          let mate = null, md = Infinity;
          for (const a of alive) { if (a.id === u.id || (a.kind !== "mbt" && a.kind !== "apc")) continue; const d = dist(u.x, u.y, a.x, a.y); if (d < md) { md = d; mate = a; } }
          goal = mate ? [mate.x, mate.y] : [obj ? obj.x : hill[0], obj ? obj.y : hill[1]];
        }
      }

      for (const inc of o.incoming || []) {
        if (dist(u.x, u.y, inc.x, inc.y) < 3 * FP) { goal = [u.x * 2 - inc.x, u.y * 2 - inc.y]; reverse = false; break; }
      }

      if (u.blocked) unstick[u.id] = 4;
      if (unstick[u.id] > 0) {
        unstick[u.id]--;
        order.throttle = -Math.round(FP * 0.7);
        order.steer = (u.id % 2 === 0) ? FP : -FP;
      } else if (goal && o.canMove) {
        let want = angleTo(u.x, u.y, goal[0], goal[1]);
        const offsets = [0, 341, -341, 683, -683, 1024, -1024, 1365, -1365];
        for (const off of offsets) {
          const a = (want + off) & (FULL - 1);
          const rad = (a / FULL) * 2 * Math.PI;
          if (passable(u.x + Math.cos(rad) * FP * 1.5, u.y + Math.sin(rad) * FP * 1.5)) { want = a; break; }
        }
        const d = angDiff(u.heading, want);
        order.steer = Math.max(-FP, Math.min(FP, Math.round((d / spec.turnRate) * FP)));
        order.throttle = Math.abs(d) > 512 ? Math.round(FP * 0.25) : (reverse ? -Math.round(FP * 0.5) : FP);
      }

      // weapons: everyone focuses the shared target when it is in range, else nearest
      const shoot = target || near;
      if (shoot && spec.gun.mode !== "none") {
        const d = dist(u.x, u.y, shoot.x, shoot.y);
        const ss = spec.gun.shellSpeed || FP;
        const flight = d / ss;
        const m = mem[shoot.id];
        let px = shoot.x, py = shoot.y;
        if (m && m.tick < tick) {
          const dt = tick - m.tick;
          if (dt > 0 && dt < 40) { px = shoot.x + ((shoot.x - m.x) / dt) * flight * 0.8; py = shoot.y + ((shoot.y - m.y) / dt) * flight * 0.8; }
        }
        if (spec.gun.mode === "direct") {
          order.aimAt = [px, py];
          const aimed = Math.abs(angDiff(u.turret, angleTo(u.x, u.y, px, py))) <= spec.gun.aimTolerance;
          if (u.reload === 0 && aimed && d <= spec.gun.maxRange && d >= spec.gun.minRange) order.fire = true;
        } else if (u.reload === 0 && d >= spec.gun.minRange && d <= spec.gun.maxRange) {
          order.fire = [px, py];
        }
      } else if (shoot && spec.gun.mode === "none" && spec.secondary && best <= spec.secondary.maxRange) {
        if (u.reload2 === 0) order.fire = true;
      }
      orders.push(order);
    }
    return { units: orders };
  },
};