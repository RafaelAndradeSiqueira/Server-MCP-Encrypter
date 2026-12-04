import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";


export async function createTestClient() {
    const transport = new StdioClientTransport({
        command: "node",
        args: ["src/index.ts"],
    });
    const client = new Client({
            name: "TestClient",
            version: "1.0.0",
        }, {
            capabilities: {}
        }
    );

    await client.connect(transport);

    return client;
}