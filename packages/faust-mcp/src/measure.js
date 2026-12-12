// Measures of a rendered signal. Kept apart from the compiler code, with no dependency,
// so that it can move to a probe library shared with the Faust IDE.

function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const a = (-2 * Math.PI) / len;
        for (let i = 0; i < n; i += len) {
            for (let k = 0; k < len / 2; k++) {
                const c = Math.cos(a * k), s = Math.sin(a * k);
                const ur = re[i + k], ui = im[i + k];
                const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
                const vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
                re[i + k] = ur + vr; im[i + k] = ui + vi;
                re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
            }
        }
    }
}

export const db = (x) => (x > 0 ? +(20 * Math.log10(x)).toFixed(2) : null);
export const r = (x, d = 6) => +x.toFixed(d);

/** Level, DC, NaN, clipping, tail, and a spectrum summary of one channel. */
export function measure(ch, sampleRate, { fromStart = false } = {}) {
    let peak = 0, sum = 0, dc = 0, nan = 0, clipped = 0, finite = 0;
    for (const v of ch) {
        if (!Number.isFinite(v)) { nan++; continue; }
        finite++;
        const a = Math.abs(v);
        if (a > peak) peak = a;
        if (a > 1) clipped++;
        sum += v * v;
        dc += v;
    }
    const rms = finite ? Math.sqrt(sum / finite) : 0;
    const m = {
        peak: r(peak), peakDb: db(peak), rms: r(rms), rmsDb: db(rms),
        dc: r(finite ? dc / finite : 0), nonFinite: nan, clipped
    };
    // last sample above -60 dB of the peak: length of the sound or of the tail
    if (peak > 0) {
        const thr = peak * 1e-3;
        let last = -1;
        for (let i = ch.length - 1; i >= 0; i--) if (Math.abs(ch[i]) > thr) { last = i; break; }
        m.lastAboveMinus60dBSec = r((last + 1) / sampleRate, 4);
    }
    // spectrum of a Hann-windowed frame: from the middle of the signal, or from its start
    // for an impulse response (fromStart)
    if (peak > 0 && !nan) {
        let size = 1;
        while (size * 2 <= Math.min(ch.length, 16384)) size *= 2;
        if (size >= 256) {
            const start = fromStart ? 0 : Math.max(0, Math.floor((ch.length - size) / 2));
            const re = new Float64Array(size), im = new Float64Array(size);
            for (let i = 0; i < size; i++) re[i] = ch[start + i] * (fromStart ? 1 : 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1))));
            fft(re, im);
            let best = 1, bestMag = 0, num = 0, den = 0;
            for (let k = 1; k < size / 2; k++) {
                const mag = Math.hypot(re[k], im[k]);
                const f = (k * sampleRate) / size;
                if (mag > bestMag) { bestMag = mag; best = k; }
                num += f * mag; den += mag;
            }
            m.dominantHz = r((best * sampleRate) / size, 1);
            m.centroidHz = den ? r(num / den, 1) : null;
        }
    }
    return m;
}


// ------------------------------------------------------------ frequency response
// Same method and names as faustprobe's --freqresp (faust-rs, and its TypeScript port):
// the transform of the impulse response evaluated at each frequency by direct summation,
// after three renders that check the program is linear and time-invariant.

/** N log-spaced frequencies from fmin to fmax. */
export function logGrid(n, fmin, fmax) {
    if (n <= 1) return [fmin];
    const out = [];
    for (let i = 0; i < n; i++) out.push(+(fmin * Math.pow(fmax / fmin, i / (n - 1))).toPrecision(12));
    return out;
}

/** The transform of a response at omega (radians per sample), by Horner's rule. */
export function transform(h, omega) {
    const sin = Math.sin(omega), cos = Math.cos(omega);
    let re = 0, im = 0;
    for (let k = h.length - 1; k >= 0; k--) {
        const nre = re * cos + im * sin + h[k];
        im = im * cos - re * sin;
        re = nre;
    }
    return [re, im];
}

/** Share of the energy in the last tenth of a response; null when it is silent. */
export function tailEnergyFraction(h) {
    let total = 0;
    for (const v of h) total += v * v;
    if (total === 0) return null;
    const tail = Math.max(Math.floor(h.length / 10), 1);
    let e = 0;
    for (let i = h.length - tail; i < h.length; i++) e += h[i] * h[i];
    return e / total;
}

/** Above this share, the response was cut while still ringing. */
export const RINGING = 1e-6;

export const shiftFor = (frames) => Math.max(Math.min(37, Math.floor(frames / 4)), 1);

/** Excitation of each linearity check: [frame, amplitude] pairs. */
export const CHECKS = {
    homogeneity: () => [[0, -0.5]],
    time_invariance: (shift) => [[shift, 1]],
    superposition: () => [[0, 1], [1, 0.5]]
};

/** What a linear time-invariant program answers to a check, from its impulse response h. */
export function expectedFor(check, h, shift) {
    const out = new Float64Array(h.length);
    for (let k = 0; k < h.length; k++) {
        out[k] = check === 'homogeneity' ? -0.5 * h[k]
            : check === 'time_invariance' ? (k >= shift ? h[k - shift] : 0)
            : h[k] + 0.5 * (k >= 1 ? h[k - 1] : 0);
    }
    return out;
}

export const USUAL_CAUSE = {
    homogeneity: 'a saturation, a rectifier, a threshold, or an output that does not come from the input',
    time_invariance: 'a modulation (an LFO on a coefficient, a tremolo), an envelope, a noise source, or a smoothed control still moving (use settle)',
    superposition: 'a rank-order operation (median, min, max) over neighbouring samples'
};
