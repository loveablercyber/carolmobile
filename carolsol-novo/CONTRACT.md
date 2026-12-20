# CarolSol Novo — Contrato de construção (Fase 1)
Stack: Node 20+ (ESM), única dependência externa `pg`. Sem build. Servidor em `server/`, páginas estáticas + JS em `public/`, schema/seed em `db/`, scripts em `scripts/`. Porta `PORT` (3000). Health: `GET /healthz` → `{ok:true, db:true}`.

## Banco (Postgres novo)
Tabelas: `categorias`, `servicos`, `grade_precos` (servico_id, comprimento, gramas, preco), `ajustes` (servico_id, rotulo, preco, duracao_min, ordem — p/ coloração por tubo e comprimentos de tratamento), `opcionais`, `servico_opcionais`, `clientes` (telefone único normalizado só dígitos com DDI 55), `agendamentos`, `agendamento_opcionais`, `fichas`, `lembretes`, `avaliacoes`, `eventos`, `configuracoes` (chave/valor), `codigos_acesso`, `sessoes_cliente`, `admin_usuarios`, `sessoes_admin`, `conversas_whatsapp`, `pagamentos`.
- servicos: id, categoria_id, nome, descricao, foto_url, preco_base (nullable), preco_tipo ('fixo'|'a_partir_de'), duracao_min, sinal_tipo ('nenhum'|'fixo'|'percentual'), sinal_valor, precisa_avaliacao bool, retorno_dias (nullable, p/ lembrete preventivo), garantia_dias, mostrar_site bool, mostrar_whatsapp bool, ativo bool, ordem int.
- agendamentos: id, cliente_id, servico_id, inicio timestamptz, duracao_min, preco_total numeric, sinal_valor numeric, sinal_status ('nao_exigido'|'aguardando'|'pago'|'simulado_pago'), status ('confirmado'|'aguardando_sinal'|'concluido'|'cancelado'|'remarcado'), canal ('site'|'whatsapp'|'admin'), snapshot jsonb (serviço, grade/ajuste, opcionais com preço/duração, política), avaliacao_id (nullable, liga avaliação→serviço final), criado_em.
- Bloqueio: agenda única; conflito = sobreposição de [inicio, inicio+duracao) com status confirmado/aguardando_sinal. Transação com lock (advisory lock ou exclusion constraint) — nunca dupla reserva.
- Expediente em configuracoes: seg-sex 09:00–19:00, sáb 09:00–16:00, dom fechado; slot 30 min; antecedência mínima 60 min; horizonte 30 dias.

## API pública (JSON)
- GET /api/catalogo → categorias + serviços (mostrar_site) com grade/ajustes/opcionais ligados
- GET /api/horarios?servico_id&duracao_min&data=YYYY-MM-DD → slots livres que cabem
- POST /api/agendamentos {nome, telefone, servico_id, grade:{comprimento,gramas}|ajuste_id, opcionais:[ids ou {id,ajuste_id}], inicio} → cria cliente (perfil automático), valida preço no servidor (nunca confiar no cliente), retorna agendamento + sinal
- POST /api/pagamentos/sinal {agendamento_id} → Pix (simulado ou SumUp conforme PAYMENTS_MODE)
- POST /api/cliente/codigo {telefone} → gera código (em modo teste retorna `codigo_teste` apenas se WHATSAPP_MODE!=producao)
- POST /api/cliente/entrar {telefone, codigo} → sessão (cookie httpOnly)
- GET /api/cliente/me → agendamentos futuros, histórico/fichas, garantia, lembrete de retorno
- POST /api/cliente/remarcar {agendamento_id, novo_inicio}; POST /api/cliente/cancelar {agendamento_id}; POST /api/cliente/repetir {ficha_id|agendamento_id} → pré-preenche novo agendamento
- POST /api/cliente/ciencia {ficha_id} → registra ciência das orientações
- POST /api/cliente/avaliacao {agendamento_id, nota, comentario}
- POST /webhook/whatsapp (Evolution) + GET /webhook/whatsapp (verificação) — motor do bot em server/whatsapp.js
- POST /webhook/sumup

## API Admin (cookie de sessão admin)
- POST /api/admin/entrar {email, senha}; POST /api/admin/senha (troca obrigatória se senha inicial)
- GET /api/admin/hoje?data= ; GET /api/admin/agenda?de&ate
- CRUD /api/admin/categorias, /api/admin/servicos (incl. grade e opcionais no mesmo payload — 1 tela), POST /api/admin/servicos/:id/duplicar, PATCH interruptores
- CRUD /api/admin/opcionais
- GET /api/admin/clientes, GET /api/admin/clientes/:id (fichas+agendamentos), POST /api/admin/fichas (foto antes/depois via upload multipart simples ou base64 → volume /data/uploads; consentimento bool), POST /api/admin/agendamentos/:id/concluir (gera ficha + agenda pós-atendimento + lembrete de retorno)
- GET /api/admin/lembretes; POST /api/admin/lembretes/:id/enviar
- GET /api/admin/avaliacoes
- GET/PUT /api/admin/configuracoes

## Regras de preço/tempo (servidor é a fonte)
total = (grade|ajuste|preco_base) + Σ opcionais; duracao = servico.duracao + Σ opcionais.duracao (+ ajuste de duração quando houver). Se precisa_avaliacao: agendamento criado é a AVALIAÇÃO (15 min, R$40 sinal abatido); após a Carol aprovar no painel (POST /api/admin/agendamentos/:id/aprovar-avaliacao), libera link/fluxo do serviço final. Sinal: fixo | percentual do total | avaliação R$40.

## Pagamentos
PAYMENTS_MODE=simulado (default): gera Pix simulado (QR textual + botão confirmar em ambiente de teste), sinal_status='simulado_pago', tudo sinalizado na UI "ambiente de teste". PAYMENTS_MODE=sumup: usa SUMUP_API_KEY/SUMUP_MERCHANT_CODE/SUMUP_ENVIRONMENT (checkout Pix SumUp), webhook confirma. Nunca dinheiro real sem aval de Antonio.

## WhatsApp
WHATSAPP_MODE=desligado|teste|producao. Evolution API: EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCE. Bot: estados em conversas_whatsapp; menus por listas/botões (fallback texto numerado); inclui etapa comprimento/gramas e tubos; mesmo motor de preços/horários; handoff "Falar com a Carol" grava resumo e pausa o bot na conversa. Lembretes: worker a cada 5 min processa fila (confirmação, 24h, 2h, retorno preventivo, pós-atendimento). Em modo teste/desligado, mensagens são registradas em `eventos` como "simuladas", nunca enviadas.

## Front (public/)
Páginas: `/` home, `/agendar`, `/minha-area`, `/painel` (admin), `/entrar` (admin). CSS único `css/app.css`, JS por página. Visual do protótipo aprovado: Playfair Display + Jost (Google Fonts com fallback serif/sans), paleta #221713/#3a2721/#c98568/#C97945/#f8efe8/#F5ECE5/#fffaf6, base 18px, alvos ≥48px, sem rolagem horizontal, barra de total fixa no agendamento. Logos: /assets/monograma-cs-transparente.svg (fundo escuro), /assets/monograma-cs-escuro.svg (fundo claro), /assets/sol-hair-closet-logo-transparent.png (loja/rodapé). Profissional única: Carol Sol · especialista — nenhuma lista de profissionais.

## Envs (nomes; valores só no Coolify)
DATABASE_URL, PORT, APP_URL, SESSION_SECRET, ADMIN_EMAIL, ADMIN_INITIAL_PASSWORD, PAYMENTS_MODE, SUMUP_API_KEY, SUMUP_MERCHANT_CODE, SUMUP_ENVIRONMENT, WHATSAPP_MODE, EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCE, WHATSAPP_OFICIAL (exibição), UPLOAD_DIR=/data/uploads, TZ=America/Sao_Paulo.
