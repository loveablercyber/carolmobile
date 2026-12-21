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
| `WHATSAPP_CONFIG_SIMULADO` | `1` força o configurador de WhatsApp simulado (QR de demonstração, sem Evolution real) |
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

## Configurador WhatsApp (QR code, no Painel da Carol)

Aba **WhatsApp** do painel (`/painel`): estado da conexão, QR code grande com
passo a passo, desconectar, modo Teste/Produção, número oficial, aval de
produção e últimos eventos. Backend em `server/whatsapp-config.js`, rotas
`/api/admin/whatsapp/*` (todas com sessão admin).

- **Conectar**: garante a instância na Evolution (`WHATSAPP-BAILEYS`, QR
  ligado), configura o webhook para `APP_URL/webhook/whatsapp` (eventos
  `MESSAGES_UPSERT`, `CONNECTION_UPDATE`, `QRCODE_UPDATED`) e mostra o QR
  (`/instance/connect`). A tela confere o estado a cada 3 s e renova o QR se
  ele expirar.
- **Trava de produção**: o modo Produção só liga com **aval de Antonio**
  (`configuracoes.whatsapp_producao_aprovado=true`, ligado no painel com a
  confirmação digitada `APROVO`) **e** **número oficial confirmado**
  (`configuracoes.whatsapp_numero_oficial`). Sem os dois, o servidor recusa
  com mensagem clara e o modo efetivo fica em Teste — nenhuma mensagem real é
  enviada. Revogar o aval derruba a produção para Teste na hora. O modo
  efetivo (`configuracoes.whatsapp_modo`) governa `server/whatsapp.js`.
- **Sem Evolution real** (sem `EVOLUTION_API_URL` ou com
  `WHATSAPP_CONFIG_SIMULADO=1`): o configurador roda **simulado** — QR de
  demonstração rotulado "QR DE TESTE", conexão simulada em poucos segundos e
  aviso na tela. Nada é enviado.
- Eventos registrados em `eventos`: `whatsapp_qr_gerado`,
  `whatsapp_conectado`, `whatsapp_desconectado`, `whatsapp_modo_alterado`,
  `whatsapp_webhook_configurado` (e aval/número oficial).

## Logomarca no topo (todas as páginas)

A marca do topo é sempre **imagem** (nunca o nome em texto), no topo
esquerdo, com link para a home, altura de 48 px (44 px no celular) e texto
acessível via `alt`/`aria-label`. Trecho reutilizável para páginas novas:

```html
<!-- Salão / agendamento / painel (fundo escuro do .topo) -->
<a class="topo__marca" href="/" aria-label="Carol Sol — início">
  <img class="topo__logo" src="/assets/logo-carol-sol-topo.svg" alt="Carol Sol" width="186" height="48">
</a>

<!-- Painel da Carol (mesma marca, subtítulo do painel) -->
<a class="topo__marca" href="/" aria-label="Carol Sol — início">
  <img class="topo__logo" src="/assets/logo-carol-sol-painel.svg" alt="Carol Sol" width="186" height="48">
</a>

<!-- Loja (Sol Hair Closet, transparente oficial) -->
<a class="topo__marca" href="/loja" aria-label="Sol Hair Closet — início">
  <img class="topo__logo topo__logo--loja" src="/assets/sol-hair-closet-logo-transparent.png" alt="Sol Hair Closet" width="110" height="48">
</a>

<!-- Cursos (Invisible Academy; use a variante -claro em fundo escuro) -->
<a class="topo__marca" href="/cursos" aria-label="Invisible Academy — início">
  <img class="topo__logo topo__logo--cursos" src="/assets/invisible-academy-logo-claro.svg" alt="Invisible Academy" width="214" height="48">
</a>
```

Arquivos em `public/assets/`: `logo-carol-sol-topo.svg` (escuro),
`logo-carol-sol-topo-escuro.svg` (fundo claro), `logo-carol-sol-painel.svg`,
`sol-hair-closet-logo-transparent.png` (oficial, fundo transparente),
`invisible-academy-logo.svg` / `invisible-academy-logo-claro.svg` (símbolo
livro+estrela cobre `#C97945`, fiéis ao componente oficial). Regras: não
distorcer, não recolorir, não redesenhar; cada marca na sua área (Carol Sol
no salão/agendamento/painel, Sol Hair Closet na loja, Invisible Academy nos
cursos). Evidências visuais da Etapa 1 em
`~/workspace/goals/melhorias-do-site-carolsol/hidden_files/fase2-etapa1/`.

## Loja Sol Hair Closet (Etapa 2)

Loja completa dentro do app novo — a home aponta para `/loja` (interno); o
link externo para a loja antiga saiu da navegação e do rodapé.

- **Páginas**: `/loja` (vitrine com categorias/busca e sacola em gaveta que
  não transborda no celular), `/loja/produto/:slug` (fotos, variantes com
  preço/estoque ao vivo, quantidade, favorito), `/loja/checkout`
  (identificação nome+WhatsApp → perfil automático, endereço salvo/novo,
  cupom, resumo com componentes somando ao total e Pix simulado declarado
  "pagamento de teste"). Em **Minha área**: Meus pedidos (status/rastreio),
  favoritos, endereços e "Comprar de novo".
- **Painel da Carol**: abas **Loja · Pedidos** (avança uma etapa por vez,
  rastreio, cancelar devolve o estoque, compra no fornecedor com checklist
  manual, clientes da loja + interruptor de profissional/atacado),
  **Loja · Produtos** (CRUD com variantes, ajuste de estoque registrado,
  categorias), **Loja · Importar** (fila AliExpress) e **Loja · Cupons**
  (cupons + regras de frete/Pix/imposto/margem).
- **Preços no servidor** (`server/loja-precos.js`): Pix −5% sobre os produtos
  (como na loja atual: R$ 285,44 → R$ 271,17), frete fixo R$ 20 com grátis a
  partir de R$ 299 (configurável em `configuracoes`: `loja_frete_fixo`,
  `loja_frete_gratis_acima`, `loja_pix_desconto_pct`), importados com frete
  incluso e prazo internacional exibido. Importação: preço final = custo +
  frete + imposto + taxa de pagamento + margem, com os componentes somando
  exatamente ao total. Atacado só para cliente marcada como profissional
  (`clientes.profissional`), com quantidade mínima.
- **Estoque**: reservado na criação do pedido (movimento `reserva`),
  confirmado no pagamento e liberado no cancelamento (`liberacao`); todo
  movimento fica em `loja_estoque_movimentos` + evento `estoque_movimento`.
  Importado é sob encomenda (sem estoque local). Eventos: `pedido_criado`,
  `pedido_pago`, `pedido_status`, `estoque_movimento`,
  `importacao_publicada`, `cupom_usado`.
- **Pagamento**: reaproveita `PAYMENTS_MODE=simulado` — Pix fictício com botão
  "Simular pagamento (teste)"; nenhum dinheiro real. Em `PAYMENTS_MODE=sumup`
  o checkout da loja responde que o pagamento real ainda não foi ativado
  (ativação é etapa futura, com aval de Antonio).
- **Importação AliExpress (assistida/manual nesta etapa)**: sem API oficial
  ainda. Colar o link guarda a importação na fila e tenta ler título/foto da
  página pública (`og:title`/`og:image`) quando acessível — o resultado fica
  em `metadados.extracao` e a revisão é sempre conferida pela Carol (título
  PT, custo, frete, margem editável, prazo). Publicar cria o produto
  importado com 1 clique. A compra no fornecedor continua manual e fica
  registrada no pedido (link, número, checklist) — a cliente nunca vê o
  fornecedor. **Caminho de ativação**: API oficial AliExpress com as
  credenciais da conta aprovada, substituindo `tentarExtrairMetadados` em
  `server/loja.js` por chamada autenticada (fila, margem e publicação não
  mudam), mais sincronização de preço/estoque e rastreio automático.
- **Catálogo do seed** (`scripts/seed-loja.js`, roda junto do `seed.js`):
  Fibra Russa Loiro Platinado 2 (produto real, R$ 285,44; variantes
  60/65/70cm × 100/150/200g com preços proporcionais), produtos do seed
  antigo (fibra-russa-lisa R$ 219,90, crochet, rabo de cavalo, lace), óleo +
  shampoo de cuidado com atacado, 1 importado de exemplo e cupom
  BEMVINDA10. **Pendente da Carol**: conferir preços das variantes,
  estoques e trocar as fotos ilustrativas (`/assets/loja/*.svg`) pelas reais.
- **Testes**: `tests/loja.test.js` (margem somando componentes, Pix −5%,
  cupom, frete grátis, trava de status, fornecedor fora da API pública e,
  com `CAROLSOL_TEST_DATABASE_URL`, checkout ponta a ponta com estoque,
  cancelamento, importação, recompra e atacado). Evidências visuais em
  `~/workspace/goals/melhorias-do-site-carolsol/hidden_files/fase2-etapa2/`.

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

## Cursos (Invisible Academy) e Projeto Elo — Etapa 3

**Cursos.** Vitrine em `/cursos` com preço, carga horária, nº de aulas e nível
visíveis nos cards; página do curso com grade completa (módulos/aulas), aula de
demonstração gratuita e matrícula curta (nome + WhatsApp, sem senha longa) com
Pix simulado declarado. O kit de materiais opcional soma um produto real da
loja e gera pedido vinculado (com endereço → frete da loja; sem endereço →
retirada no salão). A aluna estuda na Minha área ("Meus cursos"): progresso
salvo por aula (posição do vídeo + concluída), "continuar de onde parou" e, a
100%, certificado automático com código de verificação pública
(`/certificado/:codigo`, imprimível — baixar = imprimir/salvar PDF pelo
navegador). A Carol gerencia tudo no Painel (abas Cursos, Matrículas,
Certificados): cursos/módulos/aulas com reordenar, matrículas pagas/pendentes
com progresso aula a aula, alunas, certificados com revogação e relatórios por
curso. Cupons são os mesmos da loja, com escopo (loja/cursos/ambos) editável em
Loja · Cupons; o seed traz `ALUNA10` (10% no curso).

**Projeto Elo.** Página `/elo` com os números de transparência, os 5 passos
(doação → triagem → preparo → entrega → impacto), histórias, formulário de
doação (gera protocolo `ELO-AAAA-NNNN` na hora) e de solicitação de
peruca/cabelo. A doadora acompanha na Minha área ("Meu Projeto Elo") ou pelo
protocolo + WhatsApp, sem login. No Painel (aba Projeto Elo), a Carol faz a
triagem avançando uma etapa por vez (a ordem é travada no servidor), trata as
solicitações e edita os números de transparência do mês.

**Simulados e caminho de ativação.** Pix de matrícula é simulado (fora do modo
simulado a matrícula responde 503; ativar = ligar o Pix real SumUp já usado no
sinal, com aval de Antonio). Os vídeos das aulas são placeholders declarados
("vídeo em preparação" + texto completo): a Carol cola o link real
(YouTube/Vimeo/arquivo) em cada aula no Painel e o player passa a exibir. As
fotos dos cursos e as imagens/histórias do Elo são ilustrativas declaradas até
a Carol conferir as reais (com autorização das participantes no Elo).

**Pendências da Carol nesta etapa:** conferir preços/cargas dos cursos 2–5
(Fita Invisible R$ 397/20h, Micro Link R$ 497/24h, Colorimetria R$ 247/12h,
Gestão R$ 197/10h — editáveis no Painel), preço do kit (R$ 149,90), gravar/subir
os vídeos reais, fotos reais dos cursos e fotos/histórias reais do Elo.

## Extras de receita do salão — Etapa 4

Planos de manutenção mensal, pacotes fechados, lista de espera automática,
produto na confirmação, combos com material da loja e atacado B2B com
aprovação. Detalhes de contrato em `CONTRACT.md` (seção Etapa 4).

- **Plano mensal**: a cliente assina em `/planos` (Pix simulado da 1ª
  mensalidade) e ganha créditos do mês (ex.: 1 manutenção + 1 tratamento) +
  desconto nos extras. Ao agendar serviço incluso, o crédito cobre o
  preço-base (sem sinal); extras pagam no dia. Renovação mensal é
  **simulada e declarada**: no vencimento nasce fatura simulada e os
  benefícios pausam até o pagamento (SumUp recorrente real = ativação
  futura). Carol gerencia tudo no Painel → aba **Planos e pacotes**
  (CRUD, pausar/cancelar, relatório de receita recorrente simulada).
- **Pacotes**: preço fechado com validade (ex.: aplicação + 2 manutenções).
  O saldo é usado no agendamento, sem sinal; cancela → saldo volta.
- **Lista de espera**: sem horário no agendamento, a cliente entra na
  espera com período preferido. Cancelamento/remarcação libera vaga →
  oferta automática com 2h para aceitar (em WhatsApp teste a mensagem é
  registrada, nunca enviada; a cliente aceita em 1 toque na Minha área).
- **Produto na confirmação**: após agendar, a tela oferece 1–2 produtos de
  cuidado relacionados (mapeamento editável no cadastro do serviço).
  Aceitar gera pedido da loja com **retirada no salão no dia** (Pix
  separado do sinal, frete 0, desconto Pix aplicado).
- **Combos com material**: serviço pode vincular produto da loja (ex.:
  combo Fita → Fibra Russa). Ao concluir o atendimento, o estoque baixa
  (movimento registrado) e a ficha mostra o material usado. Sem estoque,
  a conclusão é barrada com aviso — nunca baixa em silêncio.
- **Atacado B2B**: seção "Para profissionais" na loja; a profissional
  solicita, a Carol aprova no Painel e o preço de atacado libera.
- Valores dos planos/pacotes do seed são ponto de partida **a conferir
  com a Carol** (editáveis no Painel; o seed não sobrescreve ajustes dela).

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

- `server/` — HTTP, API, agenda, pagamentos, WhatsApp, lembretes, admin, loja, cursos (Invisible Academy) e Projeto Elo.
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
