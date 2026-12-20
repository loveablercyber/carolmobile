# Relatório de migração CarolSol (sistema antigo -> novo)

Gerado em: 2026-12-20T23:38:14.454Z
Modo: somente leitura (nenhuma importação)

## Banco antigo não acessado

A variável `OLD_DATABASE_URL` não está definida neste ambiente, então o banco antigo não foi lido.
Para gerar o relatório completo, defina `OLD_DATABASE_URL` (somente leitura) e rode novamente:

```bash
OLD_DATABASE_URL=postgres://... node scripts/migracao.js
```

## Plano de importação (quando o acesso existir)

1. Inspecionar tabelas de clientes e agendamentos do banco antigo (somente leitura).
2. Importar clientes por telefone normalizado (DDI 55), sem duplicar.
3. Importar agendamentos futuros como snapshots legados (`legado=true`), com serviço/valor a confirmar.
4. Conferir conflitos de horário um a um no painel antes do corte de domínio.
5. Histórico antigo entra como leitura (fichas), sem bloquear a agenda nova.