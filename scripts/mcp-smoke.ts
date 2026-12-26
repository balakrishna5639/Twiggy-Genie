import "dotenv/config";
import { strict as assert } from "node:assert";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const BASE_URL = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const MCP_URL = process.env.MCP_SERVER_URL || `${BASE_URL}/mcp`;

const REQUIRED_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

async function run() {
  console.log(`Checking eval token endpoint at ${BASE_URL}/api/eval/token ...`);
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  assert.equal(tokenRes.status, 201, `Expected 201 from /api/eval/token, got ${tokenRes.status}`);
  const { token } = (await tokenRes.json()) as { token: string };
  assert.ok(token && token.length > 20, "Token should be a non-empty string");

  console.log(`Connecting MCP client to ${MCP_URL} ...`);
  const client = new Client({ name: "twiggy-mcp-smoke", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);

  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const req of REQUIRED_TOOLS) {
      assert.ok(names.includes(req), `Missing required MCP tool: ${req}`);
    }
    console.log(`All ${REQUIRED_TOOLS.length} required tools present (total: ${names.length}).`);

    const search = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", max_price: 400, limit: 5 },
    });
    assert.ok(!search.isError, `search_restaurants failed: ${JSON.stringify(search.content)}`);

    const menu = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "R001" },
    });
    assert.ok(!menu.isError, `get_menu(R001) failed: ${JSON.stringify(menu.content)}`);

    // Invalid dish_id must return isError=true
    const badAdd = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: "D9999", quantity: 1 },
    });
    assert.equal(badAdd.isError, true, "Expected isError=true for invalid dish_id");

    // Empty place_order without valid confirmation_id must fail
    const badPlace = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: "cfm_invalid" },
    });
    assert.equal(badPlace.isError, true, "Expected isError=true for invalid confirmation_id");

    console.log("MCP smoke test passed.");
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error("MCP smoke test failed:", err);
  process.exit(1);
});
