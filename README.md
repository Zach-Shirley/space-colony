# Space Colony

**Status: v1.9 (December 2026).** An idle colony sim for desktop and phones.

Land on a dead world with one lander and three colonists. Build mines, solar arrays, oxygen plants, farms, habitats and labs on a small grid, and keep everyone breathing and fed. Research opens new buildings and more land. Air processors terraform the planet: over a long arc it gets air, clouds, rain, lakes, moss, meadows and forests, and the map and the globe turn from rust to green and blue. Once it's alive, build a spaceport and launch a colony ship to the next world.

**Play:** https://zach-shirley.github.io/space-colony/

![Space Colony: a terraformed colony with lakes and meadows](docs/screenshot.png)

## How to play

- Pick a building in the **Build** list, then tap tiles to place it. Tap a building to see what it makes, upgrade it or knock it down. Tap empty ground for a quick-build menu.
- **Colonists** need air 🫧 and food 🌾. If either runs out they start leaving. They fill your habitats over time and crew your buildings; short crew means slower buildings.
- **Mood:** the face on the colonist chip shows how the colony feels. Crowding wears it down as the colony grows; spare air and food, **Commons** ⛲ parks, Biodome gardens and a greener planet lift it; power cuts, shortages and dust storms hurt it. Buildings work at ×0.85 (miserable) to ×1.15 (cheerful), and below 25 no new colonists come. Tap the resource bar to see every reason.
- **Crew priority:** in the same breakdown, choose which jobs get crew first (mining, food and air, science or terraforming) when there aren't enough colonists to go round.
- **Power** ⚡: most buildings draw power. If you use more than you make, everything that draws power slows down.
- **Tiles matter:** mines and drills make double on ore ◆, oxygen plants on ice ❄, fusion plants on a vent ♨. Craters can't be built on, but at the Lakes stage they fill with water and boost the farms, biodomes and oxygen plants next to them. A smelter boosts every mine and drill next to it.
- **Weather:** dust storms cut solar power to a third for 45 seconds (wind turbines spin faster) until the planet has lakes; meteors strike empty ground, bringing metal and leaving a fresh ore deposit.
- **Traders:** from the Clouds stage on, a trade ship sometimes parks in orbit for a minute. It sells three minutes' worth of food or air when a stock is running low, otherwise science, for 90 seconds of metal. Tap its offer to trade, or let it go.
- **Sound:** soft tones for building and research, a rising chime for each stage, a wind gust for dust storms and a whistle and thump for meteors, and a three-note chime when a trader arrives. 🔊 mutes it all.
- **Production breakdown:** tap the resource bar at the top to see what each building type makes, draws and needs, and where your colonists' air and food go.
- **Research** 🔬 is a shop: one-off unlocks (new buildings, more land) and tiered boosts that get pricier each tier.
- **Terraforming** 🌍 has 8 stages. Each stage changes the rules a little (less oxygen needed, better farms, wind power, then free air).
- **Colony ship:** from the Meadows stage you can build a spaceport and launch with a cargo of metal, food and science. You start the next world fresh, with a new map and a different planet (7 kinds: frozen, desert, toxic, cratered, overgrown, iron, and the rusty first one), each with its own sun, crops, weather and lake timing, and earn **legacy** 🌠 to spend on permanent upgrades. Later worlds need more terraforming.
- If the map is full when it's time for the spaceport, demolish something to make room.
- **Megaprojects** (World tab): four world-scale builds paid from your stockpiles, a section at a time. **Sun Mirrors** (from Clouds) brighten solar and speed terraforming; **Comet Tugs** (from Lakes) speed terraforming and add oxygen; the **Space Elevator** (from Meadows) makes the colony ship's cargo cheaper and, finished, adds half again to the legacy you earn; the **Orbital Ring** (on a living world) boosts everything and adds legacy per segment, if you'd rather stay a while than launch at once. They stay with the world they were built on, and you can see them: glints in the sky, comets overhead, a cable climbing from the Lander, a band across the sky and around the globe.
- **Achievements:** 26 of them, each worth +2% to everything.
- **Offline:** the colony keeps working while you're away, at a quarter of its speed, for up to 8 hours (legacy can raise both). You see what it made when you come back.
- ⏸ pauses (or press P). 🔊 mutes, and the setting is remembered. Saves automatically on this device.

## Run it locally

```
npm install
npm run dev        # http://127.0.0.1:5971
npm test
npm run build
```

## How it works

Vite and TypeScript, drawn on a 2D canvas, no runtime dependencies. `src/sim.ts` is the whole simulation with no DOM, so it runs in tests and in `scripts/bot.ts`, a simulated player that plays the long arc and logs when each stage, building and launch arrives. `src/data.ts` holds the buildings, research, stages, planets, megaprojects and achievements. Saves are stored in `localStorage` under `space-colony.v1`.

All rights reserved; source is public to read.
