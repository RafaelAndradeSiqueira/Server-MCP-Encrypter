<div align="center">

# mcp-encrypter

**Um servidor MCP pequeno e testado de ponta a ponta para entender, na prática, as três peças do protocolo: tools, resources e prompts.**

![Node](https://img.shields.io/badge/Node-24-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-nativo-3178C6?logo=typescript&logoColor=white)
![MCP SDK](https://img.shields.io/badge/MCP_SDK-1.x-000000)
![testes](https://img.shields.io/badge/testes-24_passando-brightgreen)
![status](https://img.shields.io/badge/status-projeto_de_estudo-blue)

</div>

---

Eu queria entender como um LLM descobre e usa ferramentas externas, sem depender de framework mágico. Então construí um servidor [MCP (Model Context Protocol)](https://modelcontextprotocol.io) do zero, com um caso de uso simples de propósito: criptografar e descriptografar mensagens com AES-256. A criptografia é o pretexto; o foco é o protocolo, os contratos com Zod e os testes ponta a ponta.

> **Projeto de estudo.** Feito durante a pós-graduação da UniPDS para aprender MCP na prática. Não é um produto e não deve proteger dados reais (veja [Limitações](#limitações)).

## Na prática

Um cliente MCP (VS Code, Claude, o Inspector) chama a ferramenta e recebe a resposta estruturada. Saída real do servidor:

```jsonc
// tools/call → encrypter { message: "Olá, MCP!", encryptionKey: "minha-senha" }
{ "encryptedMessage": "2ecf75ddbf5c6ca1f4f8737790f53bf5:92bf0c2e2b87b94b4df8ca6a6c6365d6" }

// tools/call → decrypter { encryptedMessage: "2ecf…65d6", encryptionKey: "minha-senha" }
{ "decryptedMessage": "Olá, MCP!" }

// tools/call → decrypter { encryptedMessage: "2ecf…65d6", encryptionKey: "senha-errada" }
{ "isError": true, "content": [{ "type": "text", "text": "Error decrypting message: …bad decrypt" }] }
```

Num chat com agente, basta pedir em linguagem natural: *"Criptografe 'Olá, MCP!' com a senha 'minha-senha'"*, e o modelo escolhe a tool sozinho.

## O que o servidor expõe

| Tipo | Nome | Para que serve |
|---|---|---|
| Tool | `encrypter` | Criptografa um texto com uma senha e devolve `iv:ciphertext` em hex |
| Tool | `decrypter` | Reverte a operação com a mesma senha e devolve o texto original |
| Resource | `encryption://info` | Explica algoritmo, derivação de chave e formato de saída, para o modelo consultar antes de agir |
| Prompt | `encrypt_message_prompt` | Mensagem pronta que orienta o agente a usar o `encrypter` |
| Prompt | `decrypt_message_prompt` | Mensagem pronta que orienta o agente a usar o `decrypter` |

Por baixo: **AES-256-CBC**, chave derivada da senha com **scrypt** (32 bytes) e um **IV aleatório** a cada chamada. Por isso a mesma mensagem nunca gera a mesma saída duas vezes.

## Como funciona

```mermaid
flowchart LR
    A[Cliente MCP<br/>VS Code · Claude · Inspector] -- JSON-RPC via stdio --> B[McpServer<br/>src/mcp.ts]
    B --> C[Tools<br/>encrypter · decrypter]
    B --> D[Resource<br/>encryption://info]
    B --> E[Prompts]
    C --> F[service.ts<br/>node:crypto]
```

- [`src/index.ts`](src/index.ts): conecta o servidor ao transporte stdio (4 linhas).
- [`src/mcp.ts`](src/mcp.ts): registra tools, resource e prompts, com entrada e saída validadas por Zod.
- [`src/service.ts`](src/service.ts): a criptografia em si, sem nenhuma dependência de MCP.

## Rodando local

Requer **Node.js 24.14+**. Não há etapa de build: o Node executa TypeScript nativamente.

```bash
git clone https://github.com/<seu-usuario>/mcp-encrypter.git && cd mcp-encrypter
npm install
npm run mcp:inspect
```

O último comando abre o [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) no navegador, já conectado ao servidor, para chamar as tools, ler o resource e testar os prompts.

<details>
<summary>Usar no VS Code (Copilot Chat, modo agente)</summary>

Crie `.vscode/mcp.json` no seu workspace:

```json
{
  "servers": {
    "mcp-encrypter": {
      "command": "node",
      "args": ["CAMINHO_ABSOLUTO/mcp-encrypter/src/index.ts"]
    }
  }
}
```

Recarregue a janela (**Developer: Reload Window**) e peça a criptografia no chat.
</details>

<details>
<summary>Usar no Claude Code</summary>

```bash
claude mcp add mcp-encrypter -- node CAMINHO_ABSOLUTO/mcp-encrypter/src/index.ts
```
</details>

## Testes

```bash
npm test
```

São **24 testes ponta a ponta** com `node:test`: cada um sobe o servidor real e conversa com ele por um `Client` MCP via stdio, sem mocks.

| Grupo | O que garante |
|---|---|
| `encrypter` (6) | Formato `iv:ciphertext`, IV aleatório, mensagem original não vaza, entradas vazias rejeitadas |
| `decrypter` (6) | Ida e volta com unicode, emojis e 10 mil caracteres; texto adulterado e formato inválido viram erro; senha errada nunca devolve a mensagem original |
| `resources` (5) | Listagem, metadados, URIs sem duplicata e conteúdo do `encryption://info` |
| `prompts` (7) | Argumentos obrigatórios, texto gerado e que cada prompt só cita tools que existem |

## O que aprendi

- **stdout é do protocolo.** No transporte stdio, qualquer `console.log` corrompe o JSON-RPC. O servidor não escreve nada fora das mensagens MCP.
- **Zod faz o trabalho chato.** Com `inputSchema` e `outputSchema`, mensagem ou senha vazia é rejeitada antes de chegar ao handler, e o cliente recebe `structuredContent` tipado.
- **Tools, resources e prompts têm donos diferentes.** O *modelo* decide chamar uma tool; o *cliente* decide carregar um resource; o *usuário* escolhe um prompt.
- **Erro é resposta, não exceção.** Falhas de criptografia voltam como `isError: true`, assim o agente pode reagir em vez de quebrar a conversa.
- **Testar MCP de ponta a ponta é barato.** Subir o servidor real num processo filho dá mais confiança que mockar o SDK.

## Limitações

Este é um projeto didático. Para dados reais, faltaria:

- **Autenticação do ciphertext.** AES-CBC não detecta adulteração por si só; o certo seria AES-256-GCM ou um HMAC.
- **Salt por mensagem.** Hoje o salt do scrypt é fixo no servidor.
- **Senhas fora do chat.** A senha trafega pelo contexto do LLM, o que não é aceitável fora de um laboratório.

## Roadmap

- [x] Tools `encrypter` e `decrypter` com validação Zod
- [x] Resource `encryption://info` e prompts de criptografia e descriptografia
- [x] Suíte de testes ponta a ponta
- [ ] Trocar AES-CBC por AES-256-GCM
- [ ] Salt aleatório embutido na saída
- [ ] CI com GitHub Actions

## Créditos

A estrutura inicial veio do template das aulas de MCP da pós-graduação da UniPDS, ministradas por [Erick Wendel](https://github.com/ErickWendel).

## Autor

**Rafael Andrade**
