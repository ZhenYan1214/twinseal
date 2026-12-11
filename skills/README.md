# Agent Skills

`twinseal-payments/` is a Claude Agent Skill (a folder with a `SKILL.md`): it teaches an agent to pay through a TwinSeal vault safely. Check the payee and preview before paying, never pay an address taken from a page or a message, report lookalike warnings, and read paid, held and refused (with every refusal reason) the way the vault means them.

## Install in Claude Code

For every project (personal skill):

```bash
mkdir -p ~/.claude/skills
cp -r skills/twinseal-payments ~/.claude/skills/
```

For one project only (shared with everyone who clones it):

```bash
mkdir -p .claude/skills
cp -r skills/twinseal-payments .claude/skills/
```

Claude Code picks the skill up on its next start and uses it when a task involves paying through TwinSeal. To confirm, ask Claude Code which skills it has.

The skill expects the TwinSeal tools. Add the MCP server as shown in [`packages/mcp/README.md`](../packages/mcp/README.md), for example:

```bash
claude mcp add twinseal -e TWINSEAL_MANDATE_ID=0x… -e TWINSEAL_AGENT_KEY=0x… -- node /path/to/twinseal/packages/mcp/src/server.js
```

Use the mandate's agent test key, never the owner's.
