# Security

RuneFlora runs entirely in the browser; there is no backend.

- **Plant Scripts** are JavaScript executed in a dedicated Web Worker with network globals shadowed and a 4-second timeout. This limits accidents, but it is **not** a security boundary for hostile code. Only run scripts you trust.
- **MCP over `postMessage`** accepts messages from the page's own origin by default. Extra origins must be allowed explicitly with `?mcp_origin=`. Only allow origins you control, because any allowed origin can edit and export your project.

Please report vulnerabilities privately via GitHub's **Report a vulnerability** (Security tab) rather than in a public issue.
