// MCP server (stdio) exposing the tools of tools.js.

import { createRequire } from 'module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { tools } from './tools.js';

const require = createRequire(import.meta.url);

const INSTRUCTIONS = `Faust tools: compile, render and measure, draw and look up the libraries of Faust DSP programs.
Loop for writing Faust: write the program, call compile and fix every error, then call render
(with input "impulse" or "noise" for an effect, with the controls set for a synthesizer) and check the
measures: no non-finite samples, peak below 1, expected level, frequency and decay. Before calling a
library function you are not sure of, call lib_search or lib_symbol: argument order, units and the
number of input and output signals are given there. Some library functions are GPL or AGPL: lib_symbol
gives each function's license. For a filter or an equalizer, check the curve with response. render also
plays notes and chords on a polyphonic instrument (nvoices), changes controls at given times (at), reads
bargraphs and gives descriptors (attack, decay, lufs, true-peak...); sweep checks a control over its range;
compare checks that a new version sounds the same as the old. For language questions (syntax, primitives,
compiler options, architectures, faust2xxx targets), search the manual with docs.`;

export async function startServer() {
    // stdout carries the protocol: anything printed by a library goes to stderr
    console.log = (...a) => console.error(...a);
    const server = new McpServer(
        { name: 'faust', version: require('../package.json').version },
        { instructions: INSTRUCTIONS }
    );
    for (const t of tools) {
        server.registerTool(
            t.name,
            {
                title: t.title,
                description: t.description,
                inputSchema: t.input,
                annotations: { readOnlyHint: !['render', 'diagram', 'generate', 'probe'].includes(t.name), openWorldHint: false }
            },
            async (args) => {
                try {
                    const result = await t.run(args || {});
                    return { content: [{ type: 'text', text: JSON.stringify(result, null, 1) }] };
                } catch (e) {
                    return { isError: true, content: [{ type: 'text', text: String((e && e.message) || e) }] };
                }
            }
        );
    }
    await server.connect(new StdioServerTransport());
}
