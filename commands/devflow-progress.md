---
name: devflow-progress
description: Progresso local e sync com tracker externo — status, nota, marco, resumo diário e sync sob aprovação
user_invocable: true
---

# /devflow:devflow-progress

Registra o trabalho no ledger local do Progresso e o sincroniza com o tracker externo configurado (ADR-015). Commits entram sozinhos pelo git hook; este comando cobre o resto.

## Usage

```
/devflow:devflow-progress status
/devflow:devflow-progress note "<título>" [corpo]
/devflow:devflow-progress milestone "<título>"
/devflow:devflow-progress daily
/devflow:devflow-progress sync
```

## Behavior

1. Identifique o subcomando.
2. `sync` → invoke `devflow:tracker-sync`.
3. `status`, `note`, `milestone` e `daily` → invoke `devflow:progress-ops`.
4. Tracker desligado → informe e aponte `/devflow config` §4.8 (exceto em `status`).

## Arguments

- `status` — fila local: pendentes, sincronizados, falhas e órfãos, por branch
- `note` / `milestone` — o que o git não vê: pesquisa, decisão, marco
- `daily` — resumo do dia: destaques, desafios, próximos passos
- `sync` — plano, impressão digital, aprovação e envio ao tracker. Nada é escrito sem a sua aprovação

## Examples

```
/devflow:devflow-progress status
/devflow:devflow-progress note "Investigação do bug de desconto" "reproduzido em staging"
/devflow:devflow-progress sync
```
