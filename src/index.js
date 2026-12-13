#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createAuth } from "./auth.js";
import { createGraphClient } from "./graph.js";
import { createServer } from "./server.js";

const auth = createAuth();
const server = createServer({ graph: createGraphClient({ getToken: auth.getToken }) });
await server.connect(new StdioServerTransport());
