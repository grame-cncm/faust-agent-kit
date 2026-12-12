# Faust skills for Claude

Three skills that help Claude write correct [Faust](https://faust.grame.fr) code, the functional
audio language of [GRAME](https://www.grame.fr): effects, synthesizers, filters, physical models,
plugins and web audio.

| Skill | What it does |
| :--- | :--- |
| `faust-dsp` | writes and fixes Faust programs with a check loop: look up, write, compile, render and measure (level, NaN, clipping, pitch, decay, loudness, frequency response), fix |
| `faust-libraries` | looks the functions of the Faust standard libraries up (argument order, units, signal counts, license) instead of recalling them |
| `faust-export` | turns a program into a plugin (VST, AU, CLAP, LV2), an application, firmware (Daisy, Teensy, ESP32, Bela), a web page or code in C++, C, Rust, Cmajor |

This plugin holds the skills only: Markdown instructions, no code and no server. The checks they
describe use the tools of [`@grame/faust-mcp`](https://www.npmjs.com/package/@grame/faust-mcp),
a compiler and measuring tools on WebAssembly that need Node.js 18 or later and no native Faust:
as an MCP server, or as a command line that Claude runs in your terminal, with your approval.
`faust-export` also uses a native Faust installation when there is one. The skills are the same
as in the [Faust agent kit](https://github.com/grame-cncm/faust-agent-kit), which also packages
the MCP server.

## Data

The skills send nothing by themselves. Running the `@grame/faust-mcp` tools fetches the package
from npm the first time; they then compile and render on your machine. The remote compilation
service of GRAME, which `faust-export` describes as one way to build a plugin, sends the source
code to GRAME's server: the skill tells Claude to ask you first.

## License

MIT, GRAME-CNCM. The Faust libraries have their own licenses, which the skills tell Claude to
check before a function goes into a closed-source or commercial product.
