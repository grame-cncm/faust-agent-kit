import("stdfaust.lib");
freq = hslider("freq", 440, 20, 20000, 0.01);
gain = hslider("gain", 0.5, 0, 1, 0.01);
gate = button("gate");
env = en.adsr(0.01, 0.2, 0.7, 0.3, gate);
process = os.sawtooth(freq) : ve.moog_vcf(0.5, freq * 4) : *(env * gain * 0.8) <: _, _;
