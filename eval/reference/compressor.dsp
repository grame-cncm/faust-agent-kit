import("stdfaust.lib");
threshold = hslider("threshold", -20, -60, 0, 0.1);
ratio = hslider("ratio", 4, 1, 20, 0.1);
attack = hslider("attack", 10, 0.1, 200, 0.1) / 1000;
release = hslider("release", 100, 1, 2000, 1) / 1000;
process = co.compressor_mono(ratio, threshold, attack, release);
