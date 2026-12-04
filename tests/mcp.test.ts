import {it, describe, after, before} from 'node:test'
import assert from 'node:assert'
import { Client } from '@modelcontextprotocol/sdk/client';
import { createTestClient } from './helper.ts';

type ToolResult<T> = {
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: T;
};

async function encryptMessage(client: Client, message: string, encryptionKey: string) {
    const result = await client.callTool({
        name: "encrypter",
        arguments: {
            message,
            encryptionKey,
        },
    }) as unknown as ToolResult<{ encryptedMessage: string }>;

    return result;
}

async function decryptMessage(client: Client, encryptedMessage: string, encryptionKey: string) {
    const result = await client.callTool({
        name: "decrypter",
        arguments: {
            encryptedMessage,
            encryptionKey,
        },
    }) as unknown as ToolResult<{ decryptedMessage: string }>;

    return result;
}


describe('MCP Server Tests', () => {

    let client: Client;
    const encryptionKey: string = "my-secret-passphrase";

    before(async () => {
        client = await createTestClient();
    })

    after(async () => {
        await client.close();
    })

    describe('encrypter', () => {

        it('should encrypt a message', async () => {
            const message = "Hello, World!";
            const result = await encryptMessage(client, message, encryptionKey);

            assert.ok(!result.isError, "The tool should not return an error");
            assert.ok(result.structuredContent?.encryptedMessage.length! > 60, "The encrypted message should be longer than 60 chars");
        })

        it('should return the encrypted message in the "iv:ciphertext" hex format', async () => {
            const result = await encryptMessage(client, "Hello, World!", encryptionKey);
            const encrypted = result.structuredContent!.encryptedMessage;

            assert.match(encrypted, /^[0-9a-f]{32}:[0-9a-f]+$/, "Should be a 16-byte hex IV, a colon and hex ciphertext");
            assert.strictEqual(result.content[0].text, encrypted, "Text content should match the structured content");
        })

        it('should not leak the original message in the encrypted output', async () => {
            const message = "super secret content";
            const result = await encryptMessage(client, message, encryptionKey);

            assert.ok(!result.structuredContent!.encryptedMessage.includes(message));
        })

        it('should produce different outputs for the same message (random IV)', async () => {
            const message = "Same message";
            const first = await encryptMessage(client, message, encryptionKey);
            const second = await encryptMessage(client, message, encryptionKey);

            assert.notStrictEqual(
                first.structuredContent!.encryptedMessage,
                second.structuredContent!.encryptedMessage,
            );
        })

        it('should reject an empty message', async () => {
            const result = await encryptMessage(client, "", encryptionKey);

            assert.strictEqual(result.isError, true, "Empty message should be rejected");
        })

        it('should reject an empty encryption key', async () => {
            const result = await encryptMessage(client, "Hello, World!", "");

            assert.strictEqual(result.isError, true, "Empty key should be rejected");
        })
    })

    describe('decrypter', () => {

        it('should decrypt a message back to the original text', async () => {
            const message = "Hello, World!";
            const encrypted = await encryptMessage(client, message, encryptionKey);
            const decrypted = await decryptMessage(client, encrypted.structuredContent!.encryptedMessage, encryptionKey);

            assert.ok(!decrypted.isError, "The tool should not return an error");
            assert.strictEqual(decrypted.structuredContent?.decryptedMessage, message);
            assert.strictEqual(decrypted.content[0].text, message);
        })

        it('should round-trip unicode, emojis and long messages', async () => {
            const messages = [
                "Olá, ação! Çãõ é ü",
                "🔐 mensagem secreta 🚀",
                "a".repeat(10_000),
                "linha 1\nlinha 2\ttab: com dois-pontos",
            ];

            for (const message of messages) {
                const encrypted = await encryptMessage(client, message, encryptionKey);
                const decrypted = await decryptMessage(client, encrypted.structuredContent!.encryptedMessage, encryptionKey);

                assert.strictEqual(decrypted.structuredContent?.decryptedMessage, message);
            }
        })

        it('should fail to decrypt with the wrong key', async () => {
            const message = "Hello, World!";
            const encrypted = await encryptMessage(client, message, encryptionKey);
            const decrypted = await decryptMessage(client, encrypted.structuredContent!.encryptedMessage, "wrong-passphrase");

            if (!decrypted.isError) {
                assert.notStrictEqual(decrypted.structuredContent?.decryptedMessage, message);
                return;
            }
            assert.match(decrypted.content[0].text, /Error decrypting message/);
        })

        it('should return an error for a malformed encrypted message', async () => {
            const decrypted = await decryptMessage(client, "not-a-valid-encrypted-message", encryptionKey);

            assert.strictEqual(decrypted.isError, true);
        })

        it('should return an error for a tampered ciphertext', async () => {
            const encrypted = await encryptMessage(client, "Hello, World!", encryptionKey);
            const [iv, cipherHex] = encrypted.structuredContent!.encryptedMessage.split(':');
            const tampered = `${iv}:${cipherHex.slice(0, -2)}`;

            const decrypted = await decryptMessage(client, tampered, encryptionKey);

            assert.strictEqual(decrypted.isError, true);
        })

        it('should reject an empty encrypted message', async () => {
            const decrypted = await decryptMessage(client, "", encryptionKey);

            assert.strictEqual(decrypted.isError, true);
        })
    })

    describe('resources', () => {
        const ENCRYPTION_INFO_URI = "encryption://info";

        it('should list the available resources', async () => {
            const { resources } = await client.listResources();

            assert.ok(Array.isArray(resources), "resources should be an array");
            assert.ok(resources.length > 0, "should expose at least one resource");

            for (const resource of resources) {
                assert.ok(resource.uri, "every resource should have a uri");
                assert.ok(resource.name, "every resource should have a name");
            }
        })

        it('should list the encryption-info resource with its metadata', async () => {
            const { resources } = await client.listResources();
            const info = resources.find(r => r.uri === ENCRYPTION_INFO_URI);

            assert.ok(info, `resource ${ENCRYPTION_INFO_URI} should be listed`);
            assert.strictEqual(info.name, "encryption-info");
            assert.strictEqual(info.title, "Encryption Info");
            assert.strictEqual(info.mimeType, "text/plain");
            assert.ok(info.description, "resource should have a description");
        })

        it('should not list duplicated resource uris', async () => {
            const { resources } = await client.listResources();
            const uris = resources.map(r => r.uri);

            assert.strictEqual(new Set(uris).size, uris.length);
        })

        it('should read the listed encryption-info resource', async () => {
            const { contents } = await client.readResource({ uri: ENCRYPTION_INFO_URI });

            assert.strictEqual(contents.length, 1);
            assert.strictEqual(contents[0].uri, ENCRYPTION_INFO_URI);
            assert.strictEqual(contents[0].mimeType, "text/plain");

            const [content] = contents;
            assert.ok('text' in content, "resource should return text content");

            assert.match(content.text, /Algorithm: AES-256-CBC/);
            assert.match(content.text, /Key derivation: scrypt/);
            assert.match(content.text, /Output format: <16-byte IV in hex>:<ciphertext in hex>/);
        })

        it('should not indent the resource text', async () => {
            const { contents } = await client.readResource({ uri: ENCRYPTION_INFO_URI });
            const [content] = contents;
            assert.ok('text' in content);

            for (const line of content.text.split("\n")) {
                assert.strictEqual(line, line.trimStart(), `line should not start with whitespace: "${line}"`);
            }
        })
    })

    describe('prompts', () => {
        const ENCRYPT_PROMPT = "encrypt_message_prompt";
        const DECRYPT_PROMPT = "decrypt_message_prompt";

        async function getPromptText(name: string, args: Record<string, string>) {
            const result = await client.getPrompt({ name, arguments: args });

            assert.strictEqual(result.messages.length, 1);

            const [promptMessage] = result.messages;
            assert.strictEqual(promptMessage.role, "user");
            assert.ok('text' in promptMessage.content, "prompt should return text content");

            return promptMessage.content.text;
        }

        it('should list the available prompts', async () => {
            const { prompts } = await client.listPrompts();
            const names = prompts.map(p => p.name).sort();

            assert.deepStrictEqual(names, [DECRYPT_PROMPT, ENCRYPT_PROMPT]);

            for (const prompt of prompts) {
                assert.ok(prompt.description, `prompt ${prompt.name} should have a description`);
            }
        })

        it('should require every prompt argument and describe it', async () => {
            const { prompts } = await client.listPrompts();
            const expectedArgs: Record<string, string[]> = {
                [ENCRYPT_PROMPT]: ["encryptionKey", "message"],
                [DECRYPT_PROMPT]: ["encryptedMessage", "encryptionKey"],
            };

            for (const prompt of prompts) {
                const args = prompt.arguments ?? [];
                assert.deepStrictEqual(args.map(a => a.name).sort(), expectedArgs[prompt.name]);

                for (const arg of args) {
                    assert.strictEqual(arg.required, true, `${prompt.name}.${arg.name} should be required`);
                    assert.ok(arg.description, `${prompt.name}.${arg.name} should have a description`);
                }
            }
        })

        it('should build the encrypt prompt with the given message and key', async () => {
            const message = "Hello, World!";
            const text = await getPromptText(ENCRYPT_PROMPT, { message, encryptionKey });

            assert.ok(text.includes(`Message: ${message}`));
            assert.ok(text.includes(`Encryption key: ${encryptionKey}`));
        })

        it('should build the decrypt prompt with the given encrypted message and key', async () => {
            const encrypted = await encryptMessage(client, "Hello, World!", encryptionKey);
            const encryptedMessage = encrypted.structuredContent!.encryptedMessage;
            const text = await getPromptText(DECRYPT_PROMPT, { encryptedMessage, encryptionKey });

            assert.ok(text.includes(`Encrypted message: ${encryptedMessage}`));
            assert.ok(text.includes(`Encryption key: ${encryptionKey}`));
        })

        it('should only reference tools that the server exposes', async () => {
            const { tools } = await client.listTools();
            const toolNames = tools.map(t => t.name);

            const prompts: { name: string; tool: string; args: Record<string, string> }[] = [
                { name: ENCRYPT_PROMPT, tool: "encrypter", args: { message: "hi", encryptionKey } },
                { name: DECRYPT_PROMPT, tool: "decrypter", args: { encryptedMessage: "aa:bb", encryptionKey } },
            ];

            for (const { name, tool, args } of prompts) {
                const text = await getPromptText(name, args);
                const referenced = [...text.matchAll(/the (\w+) tool/g)].map(m => m[1]);

                assert.deepStrictEqual(referenced, [tool], `${name} should reference the ${tool} tool`);
                assert.ok(toolNames.includes(tool), `${tool} should be exposed by the server`);
            }
        })

        it('should reject a call without the required arguments', async () => {
            await assert.rejects(
                client.getPrompt({
                    name: ENCRYPT_PROMPT,
                    arguments: { message: "Hello, World!" },
                }),
            );
        })

        it('should reject an unknown prompt', async () => {
            await assert.rejects(
                client.getPrompt({ name: "prompt_that_does_not_exist" }),
            );
        })
    })
})
