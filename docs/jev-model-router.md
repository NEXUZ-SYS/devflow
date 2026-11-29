# jev-model-router

O **jev-model-router** é um módulo de extensão (mod) para o **Claude Code** que utiliza o modelo de decisão **Jev** (da TypeSafe) para rotear automaticamente cada turno de conversa para o modelo de IA mais adequado, equilibrando custo, velocidade e necessidade de raciocínio.

## Como funciona

* **Classificação rápida:** Antes de cada turno, o Jev (um modelo *"System One"* focado em respostas estruturadas e probabilidades) analisa o comando do usuário.
* **Perguntas-chave:** Ele avalia o nível de mecanização da tarefa, a complexidade de raciocínio necessária e o risco/segurança envolvido.
* **Seleção dinâmica:** O router escolhe o modelo e o esforço de raciocínio ideais para aquela etapa específica, economizando em tarefas simples e usando modelos potentes apenas quando necessário.
* **Cache e Contexto:** O modelo principal da sessão costuma ser travado no início para otimizar o cache de prompt, enquanto subtarefas e turnos específicos são redirecionados.

## Instalação e Configuração

### 1. Instalar o mod via NPX
```bash
npx claude-code-templates@latest --mod productivity/jev-model-router
```

### 2. Ativar variáveis de ambiente
Habilite os hooks de função necessários no Claude Code:
```bash
export CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1
```

### 3. Configurar chaves de API
Adicione suas credenciais (OpenRouter / TypeSafe / Provedores) no arquivo de configurações:
```json
// ~/.claude/settings.json
{
  "jev_router_api_key": "SUA_CHAVE_AQUI"
}
```

> **Nota:** O Jev opera primariamente por meio da infraestrutura da [OpenRouter](https://openrouter.ai) ou da API direta da TypeSafe.
