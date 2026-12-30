/** The one install command the home page shows. Matches /docs/getting-started. */
export const INSTALL_COMMAND = "npm i @pretable/react @pretable/ui";

/** What "Copy agent prompt" puts on the clipboard. */
export const AGENT_PROMPT = `Help me add pretable, an open source React data grid, to this app.

Read these first:
- https://pretable.ai/llms.txt lists every docs page and example.
- https://pretable.ai/docs/getting-started.md covers install, styles and a first grid.
- https://pretable.ai/docs/streaming.md covers rows that arrive from a stream.

Before writing code, ask me:
1. Where should the grid live? (file path, route or component name)
2. Where does the data come from? (static array, REST, a stream, model output)
3. What does one row look like, and which field is its stable id?

Then write a short plan covering:
- ${INSTALL_COMMAND}
- importing the @pretable/ui theme and grid styles
- columns and getRowId
- the data wiring, with @pretable/stream-adapter if rows arrive from a stream

Wait for my approval before each step.
`;
