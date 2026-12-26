import "dotenv/config";
import { createMcpExpressApp } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Request, Response, NextFunction } from "express";
import { resolveUserFromToken, type AuthenticatedUser } from "@/domain/auth";
import { createMcpServerForUser } from "./server";

interface AuthedRequest extends Request {
  twiggyUser?: AuthenticatedUser;
  requireChatApproval?: boolean;
}

const port = Number(process.env.MCP_PORT ?? process.env.PORT ?? 3001);
const allowedHosts = process.env.ALLOWED_HOSTS
  ? process.env.ALLOWED_HOSTS.split(",").map((h) => h.trim()).filter(Boolean)
  : undefined;

const app = allowedHosts
  ? createMcpExpressApp({ host: "0.0.0.0", allowedHosts })
  : createMcpExpressApp();

app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", service: "twiggy-mcp-server" });
});

async function requireBearer(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith("bearer ")) {
    res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "Missing Authorization: Bearer <token> header.",
        safe_next_step: "Call POST /api/eval/token to create a test bearer token.",
      },
    });
    return;
  }
  const token = header.slice(7).trim();
  const user = await resolveUserFromToken(token);
  if (!user) {
    res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "Invalid or expired bearer token.",
        safe_next_step: "Obtain a fresh token from POST /api/eval/token.",
      },
    });
    return;
  }
  req.twiggyUser = user;
  req.requireChatApproval = req.headers["x-twiggy-agent"] === "genie";
  next();
}

app.all("/mcp", requireBearer, async (req: AuthedRequest, res: Response) => {
  const user = req.twiggyUser!;
  const handler = createMcpHandler(() =>
    createMcpServerForUser(user, { requireChatApproval: req.requireChatApproval })
  );
  const nodeHandler = toNodeHandler(handler);
  await nodeHandler(req, res, req.body);
});

app.listen(port, "0.0.0.0", () => {
  console.error(`twiggy-mcp-server listening on http://127.0.0.1:${port}/mcp`);
});
