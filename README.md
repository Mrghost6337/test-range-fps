# Test Range — FPS-prototype

Een first-person shooter-prototype dat volledig in de browser draait, gebouwd met **Three.js** en **cannon-es**. Geen installatie, geen build-stap: open de pagina en speel.

**▶ Speel online:** https://mrghost6337.github.io/test-range-fps/

## Wat zit erin

- **Test range (80×80 m)** met een schietbaan tot 400 m, materiaalmuren, trainingspoppen, een physics-zone, explosiezone en een parkourgedeelte.
- **Compound Kestrel (140×140 m)**: kantoor met 2 verdiepingen, magazijn, containerterrein, woonhuizen en wachttorens, met AI-tegenstanders die patrouilleren, op schoten reageren, dekking zoeken en flankeren.
- **Ballistiek**: kogelval, zeroing (PgUp/PgDn), penetratie door materialen, ricochets en een bullet-cam.
- **Wapens & attachments**: wapentafel (toets F) voor vizieren, laser, lamp en demper; vuurmodi, wapenwiel, granaten en C4.
- **Player mechanics**: sprinten, tactical sprint, sliden, liggen, leunen, mantlen en adem inhouden bij sniperen.
- **Audio**: echte schotopnames plus realtime gesynthetiseerde mechaniek-, impact- en echo-geluiden.

## Besturing

| Actie | Toets |
|---|---|
| Lopen / sprinten | WASD · Shift |
| Tactical sprint | 2× Shift |
| Springen / mantlen | Spatie |
| Bukken · sliden | Ctrl |
| Liggen | Z |
| Leunen | Alt + A / D |
| Vuren · richten | LMB · RMB |
| Herladen · inspecteren | R · I |
| Vuurmodus | B |
| Wapenwiel (houd) · vorig wapen (tik) | E |
| Loadout | 1–9 · scroll |
| Granaat (houd vast om te koken) | G |
| Oppakken / gooien | F · LMB |
| Melee | V |
| Sniper: zoom · adem inhouden | scroll · Shift |
| Zeroing | PgUp / PgDn |
| Laser/lamp aan-uit | T |
| Debugmenu · pauze | F1 of ` · Esc |

## Lokaal draaien

ES-modules werken niet via `file://`, dus start een simpele webserver in de map:

```bash
python3 -m http.server 8000
# open daarna http://localhost:8000
```

Three.js en cannon-es worden via `cdn.jsdelivr.net` geladen, dus je hebt een internetverbinding nodig.

## Projectstructuur

```
index.html        HUD, menu en import map
js/main.js        opstarten + hoofdlus
js/core.js        gedeelde staat, input, instellingen
js/player.js      bewegen, houdingen, camera
js/weapons.js     wapenlogica; weapondata.js = wapenstatistieken
js/ballistics.js  kogelbanen, penetratie, ricochets
js/physics.js     cannon-es wereld, props, explosies
js/ai.js          tegenstanders en figuranten
js/world.js       test range; map.js = Compound Kestrel
js/audio.js       geluid (opnames + synthese)
js/…              fx, gore, viewmodel, attachments, bench, ui, voice
audio/            schot- en herlaadopnames (zie CREDITS.md)
```

## Credits

Schot- en herlaadopnames: [Fesliyan Studios](https://www.fesliyanstudios.com/royalty-free-sound-effects-download) (royalty-free). Volgens hun voorwaarden mogen deze bestanden in projecten gebruikt worden, maar niet los herverspreid of verkocht als geluidseffecten — zie [`audio/CREDITS.md`](audio/CREDITS.md). Alle andere geluiden worden realtime gesynthetiseerd.
