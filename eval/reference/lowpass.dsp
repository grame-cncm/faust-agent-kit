import("stdfaust.lib");
process = fi.lowpass(4, hslider("cutoff", 1000, 20, 20000, 1));
