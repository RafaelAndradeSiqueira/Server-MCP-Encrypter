import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { encrypt, decrypt } from "./service.ts";

export const server = new McpServer({
    name: "@rafaelAndrade/mcp-encrypter",
    version: "1.0.0",
});

const ENCRYPTION_INFO_URI = "encryption://info";

const ENCRYPTION_INFO = [
    "Algorithm: AES-256-CBC",
    "Key derivation: scrypt (passphrase + fixed server salt -> 32-byte key)",
    "Output format: <16-byte IV in hex>:<ciphertext in hex>",
    "Notes:",
    "- Any passphrase works: the server derives a strong 32-byte key from it using scrypt.",
    "- A random IV is generated on every encryption, so the same message produces a different output each time.",
    "- Use the exact same passphrase to decrypt.",
    "- Keep the full \"iv:ciphertext\" string to decrypt later.",
].join("\n");

function errorResult(prefix: string, error: unknown) {
    return {
        isError: true,
        content: [
            {
                type: "text" as const,
                text: `${prefix}: ${error instanceof Error ? error.message : String(error)}`,
            },
        ],
    };
}

server.registerTool(
    "encrypter",
    {
        description: "Encrypts a message using a provided encryption key.",
        inputSchema: z.object({
            message: z.string().min(1, "Message cannot be empty"),
            encryptionKey: z.string().min(1, "Encryption key cannot be empty"),
        }),
        outputSchema: z.object({
            encryptedMessage: z.string().min(1, "Encrypted message cannot be empty"),
        }),
    },
    async ({ message, encryptionKey }) => {
        try {
            const encryptedMessage = encrypt(message, encryptionKey);
            return {
                content: [{ type: "text", text: encryptedMessage }],
                structuredContent: { encryptedMessage },
            };
        } catch (error) {
            return errorResult("Error encrypting message", error);
        }
    }
);

server.registerTool(
    "decrypter",
    {
        description: "Decrypts a message previously encrypted with the encrypter tool, using the same encryption key.",
        inputSchema: z.object({
            encryptedMessage: z.string().min(1, "Encrypted message cannot be empty"),
            encryptionKey: z.string().min(1, "Encryption key cannot be empty"),
        }),
        outputSchema: z.object({
            decryptedMessage: z.string(),
        }),
    },
    async ({ encryptedMessage, encryptionKey }) => {
        try {
            const decryptedMessage = decrypt(encryptedMessage, encryptionKey);
            return {
                content: [{ type: "text", text: decryptedMessage }],
                structuredContent: { decryptedMessage },
            };
        } catch (error) {
            return errorResult("Error decrypting message", error);
        }
    }
);

server.registerResource(
    "encryption-info",
    ENCRYPTION_INFO_URI,
    {
        title: "Encryption Info",
        description: "Describes the encryption algorithm, key requirements and output format used by this server.",
        mimeType: "text/plain",
    },
    async (uri) => ({
        contents: [
            {
                uri: uri.href,
                mimeType: "text/plain",
                text: ENCRYPTION_INFO,
            },
        ],
    })
);

server.registerPrompt(
    "encrypt_message_prompt",
    {
        description: "Prompt to encrypt a plain-text message using the encrypter tool.",
        argsSchema: {
            message: z.string().describe("The message to encrypt"),
            encryptionKey: z.string().describe(
                "Any passphrase to use for encryption. The server derives a strong key from it automatically."
            ),
        },
    },
    ({ message, encryptionKey }) => ({
        messages: [
            {
                role: "user",
                content: {
                    type: "text",
                    text: `Please encrypt the following message using the encrypter tool.\nMessage: ${message}\nEncryption key: ${encryptionKey}`,
                },
            },
        ],
    })
);

server.registerPrompt(
    "decrypt_message_prompt",
    {
        description: "Prompt to decrypt a message previously encrypted with the encrypter tool, using the decrypter tool.",
        argsSchema: {
            encryptedMessage: z.string().describe("The encrypted message, in the \"iv:ciphertext\" format"),
            encryptionKey: z.string().describe("The same passphrase used to encrypt the message"),
        },
    },
    ({ encryptedMessage, encryptionKey }) => ({
        messages: [
            {
                role: "user",
                content: {
                    type: "text",
                    text: `Please decrypt the following message using the decrypter tool.\nEncrypted message: ${encryptedMessage}\nEncryption key: ${encryptionKey}`,
                },
            },
        ],
    })
);
