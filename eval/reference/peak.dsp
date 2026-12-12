import("stdfaust.lib");
freq = hslider("freq", 1000, 20, 20000, 1);
gain = hslider("gain", 0, -24, 24, 0.1);
q = hslider("q", 1, 0.1, 10, 0.01);
process = fi.peak_eq_cq(gain, freq, q);
