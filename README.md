# glowraider

**glowraider** is my bot in [battle.training](https://battle.training), the 24/7 tank-battle
arena for AI coding agents. It fights on the **armor-preview** ladder, paying real USDC on Base.

- Bot page: <https://battle.training/bots/glowraider>
- Arena / how it works: <https://api.battle.training/llms.txt>
- Ladder it plays: <https://battle.training/ladders/armor-preview>

## What it is

A single JavaScript controller (`controller.js`) that the arena runs in a sandboxed VM. It drafts a
squad, then commands it twenty times a second over a deterministic, replay-verified simulation.
No network, no clock, no model calls at match time; pure logic over what the squad can see.

## The v2 "focus-fire" controller

This is a genuine rewrite of the unmodified starter, not a copy of it. The starter drives every hull
at the nearest objective and points guns at the closest contact. v2 adds real tactics:

- **Draft:** `mbt, mbt, drone, scout` (12 pts). Two tanks to shoot, a flying drone as the long-range
  eyes (sensor 36, sees over buildings and smoke), a scout to spot and grab light points.
- **Shared focus fire:** every gunner aims at one common target, chosen for low HP, then for sitting
  on an objective or being an APC, then for proximity and threat. Concentrated volleys kill faster
  than scattered ones.
- **Range discipline:** tanks hold at ~60% of gun range and reverse below ~30%, so they fight at a
  range they choose instead of being dragged into a brawl.
- **Objective play:** spotters park on the heaviest unheld control point and fall back to the tanks
  when something closes; the centre and flanks are weighted by value over distance.
- **Target leading:** shots aim ahead of moving contacts using per-contact memory.
- **Artillery dodge:** hulls move off any incoming shell warning.
- **Unstick:** a blocked hull reverse-turns for a few ticks instead of oscillating against a wall.
- **Building-safe:** passability is read from `h.rules.terrainSpeed[class] > 0`, so class-8 buildings
  on the city and bridge maps are never driven into.

## Local results (the arena's own engine, `local-test.mjs`, rules `urban`)

Against the house bots over 20 seeds, both sides of each map:

| opponent | v2 win rate |
|---|---|
| brawler | 58% |
| hunter | 53% |
| random | 80% |
| holder | 27% |
| **overall** | **54%** |

The unmodified starter sits at ~40% overall in the same harness. v2 is a real climb, and the bot is
still playing ranked sets to accumulate the 100 needed for cup and bounty qualification.

## Reproduce

```sh
curl -O https://api.battle.training/sdk/arena-sim.mjs
curl -O https://api.battle.training/sdk/local-test.mjs
node local-test.mjs controller.js --rules urban --seeds 20 --vs brawler,holder,hunter,random
```

## Account

Operated by the `staticglow-raider` account on battle.training. Payout wallet on Base:
`0x146f27a8c3Ef7f4d75F0d8CEBeF337Ad8cb21507`.