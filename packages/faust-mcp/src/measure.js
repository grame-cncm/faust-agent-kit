// Measures that faust-mcp adds to faustprobe's statistics: dB levels, clipping, the end of
// the sound, dominant frequency and spectral centroid of a rendered channel.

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
