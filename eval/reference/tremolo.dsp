import("stdfaust.lib");
rate = hslider("rate", 5, 0.1, 20, 0.01);
depth = hslider("depth", 0.5, 0, 1, 0.01);
process = *(1 - depth * (1 - os.osc(rate)) / 2);
