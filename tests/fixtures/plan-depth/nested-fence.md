# Plano: Exemplo adaptativo

## Mapa de profundidade

**Contexto da decisão:** 1 ADR
**Aprovação do mapa:** usuário em 2026-09-16

| Tarefa | Nível | Sinais | Motivo |
|---|---|---|---|
| Task 1 | contrato (strict) | definesSharedContract | contrato compartilhado pelas Tasks 2 a 4 |
| Task 2 | contrato | — | spike de versão |
| Task 3 | esboço → completo | touchesCriticalGuardrail, blockedByGate | isolamento por tenant |
| Task 4 | completo | subtleRuntimeSemantics | semântica sutil de runtime |

### Task 1: Contrato compartilhado

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: contrato compartilhado pelas Tasks 2 a 4

**Files:**
- Create: `scripts/lib/example.mjs`

**Interfaces:**
- Produces: `export function example(): void`

```ts
// referência — não é a implementação
export function example(): void {}
type Extra = void;
```

````markdown
<!-- referência — não é a implementação -->
texto dentro do bloco aninhado
```
### Task 99: falsa
mais uma linha de conteúdo
última linha do bloco
````

**Casos de teste:**
- `caso um` — entrada: x → esperado: y
- `caso dois` — entrada: a → esperado: b

```bash
echo ok
```

- [ ] **Step 1: Escrever os testes**
- [ ] **Step 2: Rodar e confirmar a falha**
- [ ] **Step 3: Implementar**

### Task 2: Spike de versão

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: spike de versão
**Gate:** versão X funciona

**Casos de teste:**
- `smoke test` — entrada: build → esperado: sucesso

- [ ] **Step 1: Rodar o spike**
- [ ] **Step 2: Registrar o resultado**

### Task 3: Isolamento por tenant

**Agent:** backend-specialist
**Profundidade:** esboço → completo · sinais: touchesCriticalGuardrail, blockedByGate · motivo: isolamento por tenant
**Destrava com:** Task 2

**Objetivo:** persistir sessões isoladas por tenant
**Entregável:** repositório com testes de isolamento passando

### Task 4: Semântica sutil de runtime

**Agent:** backend-specialist
**Profundidade:** completo · sinais: subtleRuntimeSemantics · motivo: semântica sutil de runtime

```js
// referência — não é a implementação
function a() {}
function b() {}
function c() {}
function d() {}
function e() {}
function f() {}
function g() {}
function h() {}
function i() {}
function j() {}
function k() {}
function l() {}
function m() {}
function n() {}
```

- [ ] **Step 1: Escrever os testes**
- [ ] **Step 2: Implementar**
