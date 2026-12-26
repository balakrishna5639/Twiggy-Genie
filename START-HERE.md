# Setup
1. Copy AGENTS.md, .agents/ and docs/ into your project root (.agents is a hidden folder).
2. Save the problem statement as docs/brief.md and unzip the dataset into data/.
3. Restart the agent session.

# First prompt
"Read AGENTS.md, docs/brief.md and the README in data/. List the dataset fields and any mismatch with the skills. Then plan hour 0-3. Do not code yet."

# 24-hour plan
- 0-3: schema, auth, seed, search and ETA
- 3-7: cart, orders, guardrails, tests
- 7-10: MCP server and eval token, test in MCP Inspector, deploy
- 10-15: Genie chat, approval gate, live cart
- 15-18: evals and fixes
- 18-20: UI polish, redeploy
- 20-22: README (test token steps, eval results), ARCHITECTURE.md
- 22-24: buffer. Add a bonus only if everything above works.

Sleep for a few hours if you can; take it out of the bonus time.
