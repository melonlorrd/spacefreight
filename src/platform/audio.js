// Ship sound, synthesised with Web Audio: the drive's rumble through the hull, RCS hiss, the drill, and short tones
// for alarms and events. No samples: every sound is noise and oscillators, filtered.

/**
 * @typedef {{drive: number, rcs: number, drill: number, cues: string[]}} Soundscape
 */

/** Tones for one-off cues: frequency pairs (Hz) and length (s). */
const CUES = {
    chime: {notes: [880, 1320], length: 0.12},
    caution: {notes: [660, 660], length: 0.2},
    warning: {notes: [990, 740], length: 0.18},
    impact: {notes: [60, 40], length: 0.8},
};

/**
 * Creates the ship's sound. Browsers start audio only after a user gesture, so it wakes on the first key or click.
 */
export function createAudio() {
    /** @type {AudioContext | null} */
    let context = null;
    /** @type {{drive: GainNode, rcs: GainNode, drill: GainNode} | null} */
    let voices = null;
    let muted = false;

    const wake = () => {
        if (context) {
            return;
        }
        try {
            context = new AudioContext();
            voices = {
                drive: noiseVoice(context, 'lowpass', 90, 0.9),
                rcs: noiseVoice(context, 'bandpass', 2400, 0.6),
                drill: noiseVoice(context, 'bandpass', 300, 0.5),
            };
        } catch (error) {
            console.error('Audio unavailable:', error);
        }
    };
    window.addEventListener('keydown', wake, {once: true});
    window.addEventListener('pointerdown', wake, {once: true});

    return {
        /** @param {Soundscape} sound */
        play(sound) {
            if (!context || !voices) {
                return;
            }
            const now = context.currentTime;
            const level = muted ? 0 : 1;
            voices.drive.gain.setTargetAtTime(sound.drive * 0.5 * level, now, 0.15);
            voices.rcs.gain.setTargetAtTime(sound.rcs * 0.12 * level, now, 0.05);
            voices.drill.gain.setTargetAtTime(sound.drill * 0.2 * level, now, 0.3);
            if (!muted) {
                for (const cue of sound.cues) {
                    tone(context, CUES[/** @type {keyof typeof CUES} */ (cue)] ?? CUES.chime);
                }
            }
        },
        toggleMute() {
            muted = !muted;
            return muted;
        },
    };
}

/**
 * A looping filtered noise source behind a gain set to silence.
 * @param {AudioContext} context
 * @param {BiquadFilterType} type
 * @param {number} frequency
 * @param {number} q
 */
function noiseVoice(context, type, frequency, q) {
    const length = context.sampleRate * 2;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    // Brown noise: integrated white noise, the deep rumble of a structure carrying a drive's thrust.
    let last = 0;
    for (let i = 0; i < length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        data[i] = last * 3.5;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(context.destination);
    source.start();
    return gain;
}

/**
 * Two short sine notes.
 * @param {AudioContext} context
 * @param {{notes: number[], length: number}} cue
 */
function tone(context, cue) {
    const start = context.currentTime;
    for (const [i, frequency] of cue.notes.entries()) {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.frequency.value = frequency;
        const at = start + i * cue.length;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.12, at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + cue.length);
        osc.connect(gain).connect(context.destination);
        osc.start(at);
        osc.stop(at + cue.length + 0.02);
    }
}
