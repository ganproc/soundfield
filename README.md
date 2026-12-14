# Soundfield

A web app that generates a continuous ambient soundfield from a seed. One button draws a new seed, shows it on the page, and starts playing immediately. The piece is generated ahead of the playhead and never repeats inside a session.

---

## 1. What this is

A single page in the browser. Pressing Generate draws a new seed and starts a piece that has no fixed form: the generator writes roughly thirty-two bars in front of the playhead and refills the stream as playback advances, so a session has no end and does not loop. The seed is displayed and can be typed back in to reproduce the same soundfield.

The sound follows the four-layer model in section 3, reconstructed from a public tutorial that reverse-engineers the Obsidian Soundfields style. The tutorial's numbers are kept as stated.

The only inputs are Generate and the seed field. There is no other control.

**What it is not:**

- Not a DAW. No timeline, no piano roll, no automation lanes, no per-note editing.
- Not an editor. The piece is not steered, mixed or rearranged while it plays.
- Not a sample library. No bundled field recordings, no preset packs, no downloads of third-party audio.
- Not a track finisher. Recording the stream exists (M6). Mastering, arrangement surgery and release prep do not.
- Not a batch renderer. Generating many candidates at once is outside the first build.

---

## 2. Dependencies

Three packages. `tone` is the only runtime dependency; `vite` and `typescript` are build-time only. These three were approved by the repository owner on 13 December 2026, together with his answers to the open questions at the end of this plan. Nothing else is added without the same approval, and a dependency change is proposed in its own pull request using the table format below.

| Package | Scope | Why it is needed | Alternative |
| --- | --- | --- | --- |
| `tone` | runtime | The audio graph and the scheduling clock: oscillators, `PeriodicWave` wrappers, `GrainPlayer`, `BitCrusher`, `FeedbackDelay`, `MultibandCompressor`, `Limiter`, transport time. It is the layer the whole synthesis section is written against. | Raw Web Audio API. No dependency, but every node above plus the scheduling clock and the envelope handling is written and maintained in this repository instead. |
| `vite` | build and dev | Dev server with hot reload, and the static production build. Single bundler, no config beyond the defaults. | `esbuild` alone, or no bundler at all with native ES modules and a hand-written dev server. |
| `typescript` | build and type check | Type checking across the score and synthesis seam, where a mismatched event shape is a silent audio bug. Tone ships its own types. | Plain JavaScript. No type checking, and the score contract becomes documentation only. |

No CSS framework, no UI library, no state manager, no audio helper library, no test framework. Tests run on Node's built-in test runner against the compiled output, and recording uses the browser's own `MediaRecorder` or an `AudioWorklet` capture node, so neither pulls in a package.

---

## 3. The sound

Fixed constants for every seed: 72 BPM, four beats to the bar, one chord or bass note per four bars, and a minor mode. The key, the mode and the chord progression are drawn from the seed rather than fixed, so every run is new music in the same style. F sharp minor with F#m, E, D, E is the tutorial's own example, not a constant. All four layers share one large reverb, used as an insert rather than a send.

### 3.1 Sub bass drone

The foundation. A low, nearly static bass that reads as architecture rather than rhythm.

| Parameter | Value |
| --- | --- |
| Source | sine or triangle, gently saturated, lowpass filtered |
| Progression | the drawn progression's roots, an octave or two below the pad, one note per 4 bars |
| Attack | 7 to 8 s |
| Decay | about equal to the attack |
| Sustain | slightly reduced |
| Release | about 8 s |
| Voice mode | polyphonic, at least two voices, so notes overlap and crossfade |
| Filter LFO | free-running, 4 bars (8 bars to drift across two notes) |
| Level | low; felt rather than heard |

**What breaks it:** a short attack, or mono retriggering that cuts the previous note. Either turns the drone into a bassline and the architectural claim collapses. Too much level or too much upper-harmonic content pulls the ear to the bass as an instrument.

### 3.2 Harmonic bed ("harmonic fog")

Width and suspension. Two or three pads doing different jobs: one dark and woolly in the low mids, one wide and glassy above it, one faint dissonant layer for tension. The tutorial builds one pad and notes the count can vary; the job matters, not the count.

| Parameter | Value |
| --- | --- |
| Attack | 5 s |
| Decay | 5 s |
| Release | about 6 s |
| Sustain | low |
| Sources | two wavetables through one filter, plus unison voices |
| Wavetable LFO | random, bipolar, free-running, 1 to 2 bars |
| Cutoff LFO | free-running, unipolar, 4 bars |
| Granular layer | sample pitched up one octave, looped |
| Effects | poly flanger, then the shared reverb |
| Harmony | the drawn progression, one chord per 4 bars, voiced by transposing the bass notes up, every added pitch in key |
| Bus EQ | dark; lowpass or EQ corner around 2700 Hz |

**What breaks it:** audible chord events. Long attacks and near-zero chord performance let the listener sit inside the harmony instead of being walked through it. A bright pad bus undoes the fog; 2700 Hz is the number that keeps it dark. LFO depth fails both ways: too deep wobbles like a synth patch, too shallow sounds like a frozen sample.

### 3.3 Signal environment (micro detail)

The aliveness: distant chimes, filtered noise, radio-like pings, reverse swells, wind, rain, water, air-system hiss. None of it should be consciously heard; it registers as a world being there.

| Parameter | Value |
| --- | --- |
| Source | a bed looped and cropped to remove its tail, or generated noise |
| Processing | granular scatter with filter movement, bitcrush (4 to 8 bits) |
| Space | the shared reverb, at a higher send than the pads |
| EQ | low end removed (150 to 300 Hz), high shelf lifted |
| Level | very low in the mix |

**What breaks it:** anything identifiable. A chime that can be pointed at is a foreground event and breaks the trance. Unshaped broadband noise reads as noise. Low end left in fights the sub. Absence is the other failure: without this layer the piece sounds sterile, even though nothing in it is loud.

### 3.4 High melodic pad

The emotional layer and the only element that could be called melodic. The sound is deliberately basic: two oscillators, a filter, an LFO, a delay.

| Parameter | Value |
| --- | --- |
| Source | sawtooth plus a second wavetable (a compressed sine), both through the filter |
| Filter | low cutoff, some resonance |
| Unison | several voices with detune |
| Attack | 3 s |
| Decay | 3.5 s |
| Sustain | low |
| Release | 4 s |
| Cutoff LFO | free-running, unsynced, unipolar, 0.075 Hz |
| Wavetable LFO | random, smoothed, unipolar, free-running, about 0.5 Hz |
| Effects | multiband compressor, delay, then the shared reverb |
| Content | sparse notes on a one-bar grid, not a melody |

**What breaks it:** density. A real melodic line, or notes on every bar, turns the piece into a song. Too bright or too loud puts it in front of the fog instead of above and behind it. Too low an octave collides with the pad bed.

### 3.5 Shared space and mix

- One large reverb across every layer, as an insert, so it covers most of the signal.
- Long pre-delay, gentle high-end roll-off, wide stereo imaging.
- No stereo wideners and no panning. Width comes from the reverb and the delays, and from placing layers in the frequency spectrum. Everything sits dead centre.
- Restrained compression and loudness. Nothing competes.
- Layers fade in and out between sections. Nothing is switched.

---

## 4. Architecture

### 4.1 The score stream

The generator emits a Score: a timestamped event list in bar and beat units, carrying layer id, note or parameter target, duration and velocity, plus a section header when a new section begins. It is plain data, serialisable, and convertible to MIDI later without touching synthesis.

The stream has no end. The live transport consumes events as the generator produces them, and a recorded session captures the same stream, so what is heard and what is captured cannot diverge. Nothing downstream of the score makes a musical decision.

### 4.2 Generator and lookahead

The generator holds a musical horizon of 32 bars, about 107 s at 72 BPM. When the unscheduled remainder drops below 16 bars it tops the stream up in 8-bar blocks. Everything it writes is a function of the seed and the bar index, so bar 400 of a seed is the same music whether it is reached in one sitting or generated on demand.

Two horizons are deliberately separate:

- **Musical horizon, 32 bars.** Owned by the generator. Long enough that sections and fades can be planned rather than improvised.
- **Scheduling horizon, 1 to 2 s.** Owned by the transport. Long enough to survive a slow frame, short enough that the audio clock stays the authority.

Slow parameter drift is written into the score as parameter events, not randomised at runtime, so a seed reproduces its drift and a long session does not wander somewhere unintended. Section transitions are fades with scheduled durations.

### 4.3 Live transport

One clock: the audio context. A ticker runs at roughly 200 ms, takes every score event inside the scheduling horizon, and hands it to the voice for its layer. Voices are pooled per layer and disposed after release. Bars are the scheduling unit, so a tick can create several voices at once.

Nothing is generated at the moment it is heard except the first bars, which are generated before playback starts.

### 4.4 Reverb engine

One reverb engine for the whole piece, with a per-layer send gain and a per-layer dry gain. That reproduces the tutorial's insert-on-every-layer behaviour, keeps one coherent space, and costs far less than four reverbs.

The primary build is a feedback delay network: 8 delay lines, a damping lowpass in each loop, delay lengths modulated by a slow LFO, 8 to 12 s decay, 40 to 90 ms pre-delay. The mixing is a lossy neighbour matrix rather than a Hadamard one: each line feeds itself and two neighbours, and the weights sum to one, which keeps the spectral radius at or below the per-line decay gain, so the network cannot run away. A Hadamard FDN was built first and is unstable inside a Web Audio graph: an isolated eight-line network fed 1.5 s of tone grew by six orders of magnitude in ten seconds, while the same network with a diagonal matrix decayed as predicted, and a sample-accurate simulation of the Hadamard version decays correctly. The matrix is the one thing in this section that is not what the tutorial does. Convolution with a generated impulse stays available behind the same interface for cases where the tail matters more than the CPU: a 10 s impulse at 48 kHz is 480,000 taps, and the previous render of this style took 105 s for 120 s of audio. The FDN is cheaper and can be modulated, which convolution cannot.

This is the weakest match in the build and the element to audition first. An FDN has its own density signature; it will land in the family, not identical.

Width comes from the engine, not the voices: decorrelated left and right, from asymmetric delay lengths or a separate impulse per channel. A test asserts that no panner or stereo widener node exists anywhere in the graph.

### 4.5 Determinism and the seed

One seeded PRNG (mulberry32) threaded through every random decision: note placement, LFO phase offsets, grain positions, bed modulation, drift amounts. The seed is a short string, shown on the page and accepted in the same field.

The score is a pure function of the seed and the bar index, so the same seed always produces the same music. Identical audio additionally requires the same app version and browser build, because Web Audio's own noise sources and Tone's internal randomness cannot be seeded. The mitigation is to use no built-in noise for anything audible: beds come from seeded buffers, the impulse from the seeded PRNG, grain positions from the PRNG. This is the owner's answer to open question 1, below: a seed must reproduce the same sound on any machine, not only in the browser that made it. Every noise source in the build comes from the seeded PRNG, and no Web Audio noise node is used anywhere in the graph. Recorded metadata names the seed, the app version and the browser build.

### 4.6 Modules

| Module | Owns | Does not own |
| --- | --- | --- |
| `style/` | every constant in section 3 as versioned data: layer parameters and ranges, chord sets, mix values, seed policy | synthesis, scheduling |
| `random/` | the seeded PRNG and its derivation from the seed string | musical decisions |
| `generator/` | progression, voicing, note placement and density per layer, section plan, drift targets, the lookahead and refill logic | how anything sounds |
| `score/` | the event and section types, the stream buffer, serialisation | audio |
| `voices/` | one factory per layer (`subBass`, `padBed`, `signalEnv`, `leadPad`), each returning an input, an output and a dispose | timing, harmony |
| `master/` | sum bus, the pad bus EQ at 2700 Hz, the reverb engine with per-layer send and dry gains, limiter, level meter | per-voice detail |
| `transport/` | the ticker, the scheduling horizon, voice pool and disposal against the audio clock | synthesis, musical decisions |
| `session/` | seed handling, start and stop, recording capture, metadata | anything audible |
| `ui/` | Generate, the seed field, a level meter. Nothing else | anything audible |
| `transients/` | the discontinuity check a render is judged by: the largest step against the material's own p99.9 | audio, mixing, the score |

Data flow: `seed + bar index -> generator -> score stream -> transport -> voices -> master bus and reverb -> output`, with `session/` capturing the same stream.

### 4.7 Notes from M1

- The pad's granular layer is deferred to M3. It needs a seeded bed buffer, which is the signal environment's material, and there is no sample library by policy.
- A pad voice's filter must not be parked at 0 Hz while a signal drives it. A biquad at frequency 0 is a marginally stable integrator and it runs away; the cutoff LFO adds to a base cutoff instead of supplying it. The same trap applies to the bass and lead layers.
- M1 plays quietly: about -35 dB RMS against a -2 dB limiter. The level is a separate pass rather than a bug, and it is reviewed on its own.

### 4.8 Notes from M2

- The sub bass is a second layer in the same score stream, not a second loop: one `note` event per four bars with `layer: 'bass'`, the drawn chord's root placed in octave 1 (MIDI 24 to 35), duration four bars. It refills with the pad, and both layers come from the same seed.
- It draws from its own random stream (`seed | bass | bar`), so for a given seed the pad's music is unchanged from M1. A test asserts that the pad's notes still match what the chord stream alone produces.
- Envelope 7.5 s attack, 7.5 s decay, sustain 0.68, 8 s release. A four-bar note is 13.3 s, so the next note's attack runs inside the previous note's release: a note change is a crossfade, and the cap of four live voices only matters for a tab that resumes having missed several changes at once.
- Source: a sine fundamental with a triangle at 18% beside it, through a tanh shaper whose small-signal slope is exactly one, so it adds harmonics without adding level, then a 24 dB lowpass at 90 to 140 Hz swept by a free-running LFO of four to eight bars. Pitch arrives 7 cents flat and settles 1 cent sharp over the attack, then drifts plus or minus 4 cents on another four-to-eight-bar LFO. The bloom and the drift are summed into one detune signal before they reach the oscillators, and the cutoff LFO carries the whole cutoff, base included, for the reason the pad fix records: a signal connected to a param replaces the param's value rather than adding to it.
- The bass is mostly dry and sends 0.26 into the shared reverb, against the pad's 0.62, so the low end does not muddy the space the pads sit in. It is centred, like everything else.
- **Level pass.** M1's quiet mix is fixed in the master bus rather than in the layers: one static +10.9 dB makeup gain, and a ceiling at the end of the chain. The per-layer levels are unchanged. Measured on a 90 s offline render of seed `kh7m2pqa`, at 44.1 kHz with live-like dispatch: **-16.9 LUFS integrated, true peak -1.1 dBTP, loudness range 10.4 LU**, against -18.9 LUFS, -1.2 dBTP and 10.2 LU for the same seed and window at +9 dB with the old limiter. The pass is +1.9 dB of gain and the ceiling removes about 1.8 dB of that, on the loudest section only.
- **Why the ceiling is a shaper and not the limiter.** `Tone.Limiter` is a `Compressor`, and a Web Audio compressor's curve is normalised so that 0 dBFS in is 0 dBFS out: it cannot hold a peak under full scale however hard the ratio is set. Measured, the mix's peaks rose 2.0 dB with 1.9 dB of makeup gain and landed at +0.8 dBFS, which clips. The ceiling is now a `WaveShaper` (`src/levelMath.ts`): the identity below a 0.75 knee, tanh to just under -1 dBFS above it, so the gain and the dynamics are untouched where the material actually sits. The mix's loudest moment is sustained for about 60 ms either side of its peak, so what the ceiling removes is a decibel or two of one section's level, not a transient.
- The bass is measured rather than assumed. The pad's fix made the pad louder and brighter, so the comparison that matters is against the fixed pad rather than M1: the sub-120 Hz band sat 16.4 dB below the 120 to 2000 Hz band in the `fix/pad-level` render and sits 2.0 dB below it here, so the layer adds 14.4 dB of sub-band energy relative to the pad. The balance held: the ratio moved 1.4 dB from the pre-fix measurement, so the bass level did not need to change.
- **Correction: the five transients were a measurement artefact.** The first report on PR #2 recorded five isolated transients, at 45.1, 45.2, 58.2 to 58.4 and 85.3 s, each about 14 dB above the surrounding material, and set the level pass below its target because of them. They are not in the audio. Re-measured on the same seed and window with a render that mirrors live playback, the largest sample-to-sample step in 90 seconds is 1.9 times the material's own p99.9, at 58.0 s, which is a loud moment rather than a spike, and at the five reported times the largest step is between 0.1 and 0.6 times p99.9. They are absent with the pad alone and with the bass, at 44.1 kHz and at 22.05 kHz, and in both channels.

- **Which numbers to trust.** The figures in PR #2's description and in its comment at 11:21 were measured through a harness that produced those artefacts, so its transient claim is wrong and its loudness and peak columns are close but not exact. The re-measurement recorded in this section is the one to use. Section 4.9 records how to tell the two apart, so the next person does not chase this again.

---

### 4.9 Telling a harness artefact from a graph defect

A discontinuity in a render can come from the graph or from the way the render was made, and the two look identical in a plot of the samples. What separates them:

- **The check.** A buffer passes when its largest sample-to-sample step is within four times its own 99.9th percentile step (`src/transients.ts`). The test is relative on purpose: material has large steps at its loudest moments, so an absolute ceiling either misses a small spike or rejects a loud passage, while a spike is by definition a step the material does not otherwise produce. Measured on the M2 mix, that ratio is 1.9; a single injected sample at the reported 14 dB shows up in the tens.
- **Why a ceiling cannot absorb one.** A limiter's gain envelope moves over milliseconds and a spike is one sample wide, so the spike reaches full scale while the material around it sits 14 dB lower. That is why such a spike caps the achievable loudness.
- **What an offline render does that playback does not.** An offline render keeps every voice in the graph for the whole render, because the pad disposes voices with `setTimeout` and, offline, those timers fire on the wall clock while the audio clock runs at a different speed. That is a property of the render, not of playback: it makes the render slow and its voice count grow without limit, which is what the earlier 90 s M2 render died of. Rendering with `OfflineAudioContext.suspend` every 250 ms, dispatching the score on the transport's own 1.2 s horizon from those points and running the disposal timers there reproduces live playback: the graph holds the 8 to 12 voices that are actually sounding, a 90 s render takes about 35 s, and no voice is torn down at an arbitrary moment.
- **A real-time capture is the other source of this signature.** Recording a playing page with `MediaRecorder` on a loaded machine drops buffers, and a dropped buffer is a discontinuity at an arbitrary moment that no limiter catches. If a spike appears in a capture but not in an offline render of the same seed, the capture is the suspect.
- **What to check first.** Whether the spike is in the graph at all, by rendering the same seed offline with live-like dispatch. Whether it is in one channel only, which points at a mono bug in a stereo tap rather than at a voice. And whether its timestamps move between runs, which means wall clock, or stay put, which means a graph event.


## 5. Milestones

Smallest first. Each one ends in something that can be heard and judged, and each is merged by the repository owner before the next begins.

| Milestone | Deliverable | Pass condition |
| --- | --- | --- |
| **M1** | The harmonic bed alone: one pad with the tutorial's envelopes and LFOs, the reverb engine, the 2700 Hz bus corner, and a generator that draws its own key, mode and progression and writes ahead of the playhead without repeating. Generate button, seed on screen and reproducible. No bass, no detail layer, no lead. | Ten minutes of listening with no repeated cycle and no audible seam at a refill; two different seeds sound clearly different; the same seed reproduces the same progression and drift; the page can be left playing. The judgement call: the pad and reverb on their own are worth leaving on. If they are not, nothing downstream fixes it. |
| **M2** | Sub bass layer: two overlapping voices, the drawn progression's roots in octave 1, 7 to 8 s attack, 8 s release, free-running filter LFO. Plus the level pass M1 deferred. | The bass is felt rather than heard, no pumping or gap at note changes, no level fight with the pad bus, and the mix sits between -16 and -19 LUFS with true peak under -1 dBTP. |
| **M3** | Signal environment: a generated bed through granular scatter, bitcrush, high shelf and low cut, at a level just under conscious attention. | Muting the layer makes the piece sound dead, and nothing inside it can be identified. |
| **M4** | Lead pad: saw plus compressed sine, the 0.075 Hz and 0.5 Hz LFOs, delay, sparse notes on a one-bar grid. | It adds weight above the fog without becoming a melody, and no single note is foregrounded. |
| **M5** | Long-session behaviour: drift across tens of minutes, layer entries and exits as scheduled fades, and a stable graph for hours. | A 45-minute session with no seam, no cumulative level change, flat memory and CPU, and the same seed still reproducing the same stream. |
| **M6** | Recording: capture the live stream to a file, with seed, app version and browser build in the metadata. | The file plays back as the session sounded, the metadata identifies the seed, and the same seed recorded again produces the same music. |

Style presets as data, MIDI export and batch generation are deliberately outside this table. They are reconsidered once M6 is merged.

---

## 6. Project policy

- **Plan before code.** This README is the plan. A milestone starts only after the plan for it is merged, and the plan is amended by pull request rather than in passing.
- **Every change goes through a pull request.** Repository creation, this plan and the housekeeping files are the initial setup on `main`. Everything after that is proposed on a branch and merged by the repository owner. Agents never merge, never push to `main`, and never approve their own work.
- **No new dependency without the owner's approval.** A dependency change is its own pull request containing the section 2 table row: package, scope, why it is needed, and the alternative.
- **Clean build and type check before anything is reported.** `vite build` and `tsc --noEmit` pass, with the output included in the pull request. Anything visual is reported with a screenshot of the running page, not a description.

---

## 7. Open questions

Each of these changes what gets built, not only how it is configured.

1. **Reproduction target.** Must a seed reproduce the same sound on the same browser build only, or on any machine and browser? Cross-machine reproduction constrains the grain scheduler and the reverb to arithmetic that is identical everywhere, and it changes M1's determinism test. **Answered 13 December 2026: on any machine.**
2. **Style scope.** Is every seed in F sharp minor with the F#m, E, D, E progression, or does a seed draw its own key and scale? The second makes the harmony parameterised from M1 instead of hard-coded. **Answered 13 December 2026: a seed draws its own key and progression, so every run sounds different and new.**
3. **Sound material.** Generated beds only, or a drop-in folder for the owner's own recordings? This decides the licensing surface and whether M3 has a file input.
4. **Large-scale events.** The low bass drop that recurs roughly every 64 bars in the reference material: present in the first build, or left out? It changes the section planner in M5.
5. **Recording format.** A lossless capture of the live graph, or a deterministic offline render of the seed that can be regenerated later? The first is simpler and captures exactly what was heard; the second is reproducible on another machine.
6. **Deployment.** A static site published from the repository, or a local build only? It changes the build configuration and whether a session can be opened by anyone else.
7. **Licence.** Undecided, and there is no licence file in the repository, so default copyright applies. A public repository without a licence is not open source.
