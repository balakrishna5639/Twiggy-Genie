import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";

export interface McpToolTraceEvent {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: "ok" | "error";
  errorCode?: string;
  result: unknown;
  durationMs: number;
}

export interface GenieMcpSession {
  tools: ToolSet;
  traces: McpToolTraceEvent[];
  close: () => Promise<void>;
}

const TOOLS_WITH_EXTRA_ALLERGENS = new Set([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "preview_order",
  "place_order",
]);

const TOOLS_WITH_MAX_BUDGET = new Set([
  "add_to_cart",
  "preview_order",
  "place_order",
]);

/**
 * Connects Genie to the REAL remote MCP server (/mcp) over Streamable HTTP
 * using the authenticated user's bearer token. No private database shortcuts.
 */
export async function connectGenieToMcp(params: {
  mcpUrl: string;
  bearerToken: string;
  extraAllergens?: string[];
  spokenMaxBudget?: number | null;
  onToolStart?: (event: { id: string; toolName: string; args: Record<string, unknown> }) => void;
  onToolEnd?: (event: McpToolTraceEvent) => void;
}): Promise<GenieMcpSession> {
  const client = new Client({ name: "twiggy-genie-web", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(params.mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${params.bearerToken}`,
        "x-twiggy-agent": "genie",
      },
    },
  });

  await client.connect(transport);
  const { tools: mcpTools } = await client.listTools();
  const traces: McpToolTraceEvent[] = [];
  const tools: ToolSet = {};
  // Per-turn cache for identical read-only tool calls to prevent redundant loops & rate limits.
  const READ_ONLY_TOOLS = new Set([
    "search_restaurants",
    "get_menu",
    "view_cart",
    "track_order",
    "list_orders",
  ]);
  const readCache = new Map<string, unknown>();

  for (const mcpTool of mcpTools) {
    const schema = (mcpTool.inputSchema ?? {
      type: "object",
      properties: {},
    }) as Record<string, unknown>;

    tools[mcpTool.name] = dynamicTool({
      description: mcpTool.description ?? mcpTool.name,
      inputSchema: jsonSchema<Record<string, unknown>>(schema as never),
      execute: async (rawInput) => {
        const inputArgs: Record<string, unknown> =
          rawInput && typeof rawInput === "object"
            ? { ...(rawInput as Record<string, unknown>) }
            : {};

        // Enforce additive session allergen restrictions in code regardless of whether the LLM included them.
        if (
          TOOLS_WITH_EXTRA_ALLERGENS.has(mcpTool.name) &&
          params.extraAllergens &&
          params.extraAllergens.length > 0
        ) {
          const existing = Array.isArray(inputArgs.extra_allergens)
            ? inputArgs.extra_allergens.map(String)
            : [];
          inputArgs.extra_allergens = [
            ...new Set([...existing, ...params.extraAllergens]),
          ];
        }

        // Enforce spoken rupee budget limit in code (keep stricter minimum if LLM also passed one).
        if (
          TOOLS_WITH_MAX_BUDGET.has(mcpTool.name) &&
          typeof params.spokenMaxBudget === "number" &&
          Number.isFinite(params.spokenMaxBudget)
        ) {
          const existing =
            typeof inputArgs.max_budget === "number" && Number.isFinite(inputArgs.max_budget)
              ? inputArgs.max_budget
              : params.spokenMaxBudget;
          inputArgs.max_budget = Math.min(existing, params.spokenMaxBudget);
        }

        // Deduplicate identical read-only tool calls within the same turn so the LLM
        // never wastes quota repeating the exact same search.
        const sortedKey = `${mcpTool.name}:${JSON.stringify(
          Object.keys(inputArgs)
            .sort()
            .reduce<Record<string, unknown>>((acc, k) => {
              acc[k] = inputArgs[k];
              return acc;
            }, {})
        )}`;
        if (READ_ONLY_TOOLS.has(mcpTool.name) && readCache.has(sortedKey)) {
          return {
            duplicate_call_blocked: true,
            message:
              "You already ran this exact tool call in this turn. Do NOT repeat it; answer the user directly from the previous result.",
          };
        }

        const traceId = `tc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        params.onToolStart?.({
          id: traceId,
          toolName: mcpTool.name,
          args: inputArgs,
        });

        const startedAt = Date.now();
        const response = await client.callTool({
          name: mcpTool.name,
          arguments: inputArgs,
        });
        const durationMs = Date.now() - startedAt;

        const isError = response.isError === true;
        let payload: unknown = response.structuredContent ?? null;

        if (payload === null) {
          const contentArr = Array.isArray(response.content) ? response.content : [];
          const firstText = contentArr.find(
            (c): c is { type: "text"; text: string } =>
              typeof c === "object" && c !== null && "type" in c && c.type === "text"
          );
          if (firstText) {
            try {
              payload = JSON.parse(firstText.text);
            } catch {
              payload = { text: firstText.text };
            }
          }
        }

        const errorCode =
          isError &&
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          (payload as { error?: { code?: string } }).error?.code
            ? (payload as { error: { code: string } }).error.code
            : undefined;

        const event: McpToolTraceEvent = {
          id: traceId,
          toolName: mcpTool.name,
          args: inputArgs,
          status: isError ? "error" : "ok",
          ...(errorCode ? { errorCode } : {}),
          result: payload,
          durationMs,
        };
        traces.push(event);
        if (!isError && READ_ONLY_TOOLS.has(mcpTool.name)) {
          readCache.set(sortedKey, payload);
        }
        params.onToolEnd?.(event);

        return payload;
      },
    });
  }

  return {
    tools,
    traces,
    close: async () => {
      try {
        await client.close();
      } catch {
        // Ignore transport close errors after response completes
      }
    },
  };
}

export function resolveMcpUrl(request: Request): string {
  const configured = process.env.MCP_SERVER_URL?.trim();
  if (configured) return configured;
  const origin = new URL(request.url).origin;
  return `${origin}/mcp`;
}
