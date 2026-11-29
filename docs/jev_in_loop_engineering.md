# Integração do Jev no Loop Engineering do Claude Code CLI

O **Jev** (modelo de decisão ultrarrápido da TypeSafe AI) atua como o **System One (Reflexo Rápido)** controlando o Claude, que age como o **System Two (Raciocínio Lento)**. Em loops longos de engenharia (como `/goal` ou scripts headless), o Jev responde perguntas de Sim/Não (`Noul`) ou Múltipla Escolha (`Choice`) em menos de 300ms, economizando até 90% dos tokens ao evitar que o Claude gaste tempo com decisões simples.

Abaixo estão as três principais maneiras de implementar o Jev no loop do Claude Code:

---

## 1. Roteamento de Modelos (`jev-model-router`)
O Jev atua como um guardião antes de cada prompt do loop para decidir se a tarefa exige um modelo avançado (Sonnet/Opus) ou se pode ser resolvida por um modelo mais leve (Haiku).

### Como instalar:
Abra o Claude Code CLI e execute o comando de mod de produtividade:
```bash
npx claude-code-templates@latest --mod productivity/jev-model-router
```

### Como rodar o loop:
Inicie o Claude Code habilitando os ganchos de função (*function hooks*):
```bash
CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1 claude
```
*O que acontece:* Antes de o Claude processar o loop, o Jev avalia o nível de risco e a necessidade de raciocínio da tarefa, trocando o modelo dinamicamente em milissegundos.

---

## 2. Validador de Conclusão de Tarefas (Evitar o "Falso Positivo")
Evita que o Claude encerre uma tarefa (`/goal`) sem ter verificado o resultado corretamente. Utilizando kits da comunidade (como o `jevkit`), o Jev lê a transcrição do terminal e valida se há provas reais de conclusão (ex: logs de testes bem-sucedidos).

Se o Jev retornar `false` (via primitiva `Noul`), o loop força o Claude a voltar e corrigir o código antes de encerrar a sessão.

---

## 3. Integração Direta via Plugins e MCP
Dá ao Claude a capacidade de invocar o Jev programaticamente como uma ferramenta (tool) dentro do loop de agentes.

### Via Skill Oficial:
Instale a skill da TypeSafe no Claude Code:
```bash
claude plugin marketplace add typesafe-ai/skills
```

### Via MCP Server:
Se preferir usar o protocolo MCP, adicione o `@jkudish/jev-mcp` à sua configuração do Claude.

### Exemplo de uso no Loop:
Você pode iniciar um loop enviando o seguinte comando no terminal:
> `/goal "Varra o repositório. Para cada arquivo de configuração encontrado, use a ferramenta do Jev para classificar o nível de segurança (Score de 1 a 5). Se o Jev der Score acima de 3, abra uma subtarefa para refatorar."`

---

## Resumo de Comandos para Loop Engineering
* **`/goal <condição>`**: Mantém o Claude trabalhando em loop autônomo até que a condição de sucesso (validada ou não pelo Jev) seja atingida.
* **`/loop <intervalo> <prompt>`**: Execuções recorrentes onde o Jev pode fazer a triagem inicial do estado do código a cada iteração.
