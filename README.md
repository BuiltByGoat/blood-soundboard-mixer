# Blood Soundboard Mixer

![Blood Soundboard Mixer: a walnut-cheeked mixer above a twelve-pad soundboard on a green cutting mat](screenshot.png)

A 12-pad 3D soundboard mixer that runs in the browser, rendered with WebGL and played through Web Audio. It is written in [Blood](https://github.com/anomalyco/blood) (`v0.0.22`) and compiled to one self-contained WebAssembly HTML file, so it runs offline with nothing to install.

A walnut-cheeked mixer sits at the back of a green cutting mat, with the twelve-pad soundboard in front. Each pad toggles a looping layer (kick, snare, hats, percussion, clap, ride, sub bass, arpeggio, chords, lead, vox, FX). The layers run through the mixer's GAIN, DRIVE, TONE, DECAY, LEVEL and TEMPO knobs, plus the A/B, POWER and MUTE switches. CLEAR drops the whole mix.

## Tracks

Four tracks are built in, each synthesized in Blood across the same twelve pads:

| Track | Tempo | Style |
| --- | --- | --- |
| Midnight 92 | 92 BPM, D minor | The original groove |
| Neon Drive | 118 BPM, A minor | Four-on-the-floor synthwave |
| Velvet Dub | 78 BPM, C minor | Laid-back, swung lo-fi dub |
| Circuit Break | 132 BPM, F minor | Syncopated breakbeat electro |

Pick a track with the switcher in the top-right corner, or press `[` and `]` to step through them. Tracks are synthesized in background Web Workers. On desktop all four are prepared shortly after start-up; on touch devices a track is made the first time you choose it, with its progress shown on the button. A prepared track switches instantly. Pad toggles, knobs, switches, A/B and mute carry over, and the beat LEDs and delay follow the active track's tempo.

## Credits

The 3D renderer (soft-shadowed sun, ambient occlusion, multisampled HDR, bloom, temporal reconstruction, tone mapping), the solid-modelling kit, the signed-distance print atlas, the wood skins, the desk props and the mixer hardware models come from [zhabinskiy/blood-patch-six](https://github.com/zhabinskiy/blood-patch-six) (MIT). They are adapted here to the mixer-plus-soundboard layout. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Meshes, wood, metal, labels and every sound are generated when the page loads.

## Quick start

**Play it now:** download `blood-soundboard-mixer.html` from the [latest GitHub Release](https://github.com/BuiltByGoat/blood-soundboard-mixer/releases/latest) and open it in any modern browser.

**Build from source:** Blood 0.0.22, Clang 20+ and `wasm-ld` are required.

```sh
blood test core --all-reaching
./build.sh
```

`./build.sh` writes `dist/index.html`. Open that file directly in a browser, or serve it:

```sh
python3 -m http.server 8080 --directory dist
```

## Controls

- Drag a knob vertically to turn it; double-click a knob to reset it.
- Tap a pad to toggle its layer.
- CLEAR drops the mix. A/B swaps two remembered setups.
- Click a track in the top-right switcher, or press `[` / `]`, to change tracks.

## Layout

- `core/`: state, layout, meshes, synthesis and native tests. These run without a browser.
- `web/`: the WebGL and Web Audio host, shaders and page template.
- `build.sh`: builds the wasm32 module and inlines it into `dist/index.html`.

## License

MIT. See [LICENSE](LICENSE).
