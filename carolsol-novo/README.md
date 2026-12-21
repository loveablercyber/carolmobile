# CarolSol Novo — Fase 1 (agendamento simples)

Projeto novo do CarolSol: site de agendamento + bot de WhatsApp (Evolution) +
painel da Carol, sobre um único motor de catálogo/agenda. Stack: Node 20+ (ESM),
única dependência externa `pg`, Postgres. Sem build.

## Como rodar

```bash
npm install
node scripts/migrate.js   # aplica db/schema.sql (idempotente)
node scripts/seed.js      # catálogo convertido + admin inicial (idempotente)
npm start                 # servidor na porta PORT (3000)
npm test                  # testes (integração com banco só se CAROLSOL_TEST_DATABASE_URL existir)
```

Saúde: `GET /healthz` → `{ok:true, db:true}`.

## Variáveis de ambiente (valores só no Coolify)

| Nome | Uso |
|---|---|
| `DATABASE_URL` | Postgres novo do projeto |
| `PORT` | Porta HTTP (3000) |
| `APP_URL` | URL pública (links de liberação, webhook SumUp) |
| `SESSION_SECRET` | Assinatura HMAC dos cookies de sessão |
| `ADMIN_EMAIL` | E-mail do admin inicial (criado pelo seed) |
| `ADMIN_INITIAL_PASSWORD` | Senha inicial do admin (troca obrigatória no 1º acesso) |
| `PAYMENTS_MODE` | `simulado` (padrão) ou `sumup` |
| `SUMUP_API_KEY`, `SUMUP_MERCHANT_CODE`, `SUMUP_ENVIRONMENT` | Checkout Pix SumUp |
| `SUMUP_API_BASE` | Opcional: base da API SumUp (padrão `https://api.sumup.com`) |
| `WHATSAPP_MODE` | `desligado`, `teste` ou `producao` |
| `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE` | Evolution API |
| `WHATSAPP_OFICIAL` | Número oficial exibido no site |
| `UPLOAD_DIR` | Pasta das fotos antes/depois (`/data/uploads`) |
| `TZ` | `America/Sao_Paulo` |
| `OLD_DATABASE_URL` | Somente para `scripts/migracao.js` (leitura do banco antigo) |

## Modos de pagamento

- **`PAYMENTS_MODE=simulado`** (padrão): gera Pix fictício, o sinal é confirmado
  pelo botão de teste e fica `simulado_pago`. A interface deve sinalizar
  "ambiente de teste". Nenhum dinheiro real.
- **`PAYMENTS_MODE=sumup`**: cria checkout Pix real na SumUp. O webhook
  (`POST /webhook/sumup`) reconsulta o checkout na API antes de confirmar —
  nunca confia só no corpo da notificação. Só ativar com aval de Antonio.

## Modos de WhatsApp

- **`WHATSAPP_MODE=desligado` ou `teste`**: nenhuma mensagem é enviada. Tudo é
  registrado na tabela `eventos` como `whatsapp_simulado` (visível no painel em
  Eventos). O código de acesso da cliente é devolvido como `codigo_teste` na API.
- **`WHATSAPP_MODE=producao`**: envia pela Evolution (listas/botões com fallback
  para texto numerado). Webhook: `POST /webhook/whatsapp` (e `GET` de verificação).

O bot usa o mesmo catálogo e a mesma agenda do site: agendou num canal, o
horário some do outro. "Falar com a Carol" pausa o bot na conversa e registra o
resumo (painel → Conversas → reativar bot).

## Regras centrais

- **Agenda única da Carol**: conflito é barrado por lock transacional +
  constraint de exclusão no Postgres (sobreposição impossível).
- **Preço sempre recalculado no servidor**: grade/ajuste + opcionais; o cliente
  nunca manda preço.
- **Avaliação paga**: serviços com `precisa_avaliacao` agendam primeiro a
  avaliação de 15 min (R$ 40). A Carol aprova no painel
  (`POST /api/admin/agendamentos/:id/aprovar-avaliacao`) e o sistema libera o
  serviço final com link de token único; os R$ 40 são abatidos do sinal.
- **Sinal**: fixo ou percentual por serviço (combos de ponto/entrelace R$ 50,
  microcápsula 50%, tratamentos/coloração/corte 30%). Sem sinal pago, o
  agendamento fica `aguardando_sinal` e já bloqueia o horário.
- **Lembretes** (worker a cada 5 min): confirmação, 24h, 2h, retorno preventivo
  (`retorno_dias` − antecedência configurável) e pós-atendimento com nota
  (nota ≥ 4 pede avaliação no Google; nota ≤ 3 chama a Carol).
- **Expediente** (tabela `configuracoes`, editável no painel): seg–sex 09–19,
  sáb 09–16, dom fechado; slot 30 min; antecedência 60 min; horizonte 30 dias.
  Atenção: microcápsula (600 min) + opcionais passa de 600 min e **não cabe**
  no expediente 9–19 — para oferecer micro com retirada/coloração, a Carol
  precisa ampliar o expediente no painel (ex.: 08:00–20:00) ou tratar a
  retirada em outro dia. O motor só oferece horários em que o tempo total cabe.

## Migração do sistema antigo

```bash
node scripts/migracao.js             # só relatório (scripts/relatorio-migracao.md)
node scripts/migracao.js --executar  # importa clientes + agendamentos futuros
```

O banco antigo é acessado **somente em leitura**. Agendamentos futuros entram
como `legado=true` (preço a confirmar com a cliente). Sem `OLD_DATABASE_URL`, o
relatório declara a ausência e traz o plano.

## Backup

- Banco: `pg_dump` diário do Postgres novo (Coolify/rotina do servidor), guardar
  fora do servidor. Antes do corte de domínio, backup manual conferido.
- Fotos: volume `UPLOAD_DIR` entra no backup junto com o banco (a ficha guarda
  só o caminho).
- Restauração testada = backup válido: restaurar em banco descartável e rodar
  `node scripts/migrate.js` + `npm test` com `CAROLSOL_TEST_DATABASE_URL`.

## Roteiro de teste (aceite da Fase 1)

1. **Cadastro em 1 tela**: no painel, criar um serviço com grade 2×6 e 2
   opcionais em menos de 1 minuto; conferir no site e no WhatsApp (teste).
2. **Agendamento completo**: cliente agenda microcápsula com retirada +
   coloração 2 tubos; total/tempo conferem com a grade; horário ocupado some
   do outro canal.
3. **Avaliação**: agendar combo → nasce avaliação de 15 min → pagar sinal
   simulado → aprovar no painel → abrir o link → agendar o final com R$ 40
   abatidos.
4. **Sinal**: agendar corte (30%) → Pix simulado → confirmar → lembretes
   agendados; cancelar com ≥24h gera crédito; remarcar pelo site e pelo bot.
5. **Área da cliente**: código de acesso (teste) → ver agendamentos, ficha com
   garantia/retorno, confirmar ciência das orientações, avaliar atendimento.
6. **Painel**: concluir atendimento com foto antes/depois + consentimento →
   ficha criada, pós-atendimento e retorno agendados.
7. **WhatsApp (modo teste)**: fluxo completo pelo bot via webhook simulado;
   "falar com a Carol" pausa o bot; painel reativa.
8. **Produção assistida**: com aval de Antonio, `WHATSAPP_MODE=producao` e
   `PAYMENTS_MODE=sumup` em endereço de teste; Pix real de valor simbólico
   confirma e libera o horário; lembrete chega no WhatsApp real.

## Estrutura

- `server/` — HTTP, API, agenda, pagamentos, WhatsApp, lembretes, admin.
- `public/` — páginas do site e do painel.
- `db/schema.sql` — schema completo (idempotente).
- `scripts/` — migrate, seed (catálogo convertido) e migração do banco antigo.
- `tests/` — testes unitários (`node --test`) + integração opcional com banco.

## Ambiente de teste (20/12/2026)

- URL: https://novo.carolsol.com.br (Coolify, projeto Carol Mobile, app `carolsol-novo-fase1`)
- Banco: Postgres novo `carolsol-novo-db` (separado dos bancos atuais)
- Código: branch `carolsol-novo` do repo carolmobile, pasta `carolsol-novo/` (repo privado dedicado pendente de criação manual no GitHub)
- Modos atuais: `PAYMENTS_MODE=simulado`, `WHATSAPP_MODE=teste` — nenhum dinheiro real, nenhuma mensagem real
- Produção atual (carolsol.com.br / agenda.carolsol.com.br) intacta; corte de domínio só com o "pode publicar" de Antonio
- Relatório de aceite e roteiro de teste da Carol: `~/workspace/goals/melhorias-do-site-carolsol/files/fase1-relatorio-de-aceite.md`
