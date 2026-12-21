-- CarolSol Novo — Fase 1: schema do banco (Postgres)
-- Idempotente: pode ser aplicado várias vezes sem duplicar nada.
-- Agenda única (Carol): a constraint de exclusão impede sobreposição de
-- agendamentos ativos — dupla reserva é impossível no nível do banco.

-- gen_random_uuid() é nativo do Postgres 13+ (sem extensão).

-- ---------------------------------------------------------------- categorias
create table if not exists categorias (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  descricao   text,
  foto_url    text,
  ordem       int  not null default 0,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- ------------------------------------------------------------------ serviços
create table if not exists servicos (
  id               uuid primary key default gen_random_uuid(),
  codigo           text not null unique,
  categoria_id     uuid not null references categorias(id) on delete restrict,
  nome             text not null,
  descricao        text,
  foto_url         text,
  preco_base       numeric(12,2),
  preco_tipo       text not null default 'fixo' check (preco_tipo in ('fixo','a_partir_de')),
  duracao_min      int  not null check (duracao_min between 5 and 1440),
  sinal_tipo       text not null default 'nenhum' check (sinal_tipo in ('nenhum','fixo','percentual')),
  sinal_valor      numeric(12,2) not null default 0 check (sinal_valor >= 0),
  precisa_avaliacao boolean not null default false,
  retorno_dias     int check (retorno_dias is null or retorno_dias > 0),
  garantia_dias    int not null default 30 check (garantia_dias >= 0),
  mostrar_site     boolean not null default true,
  mostrar_whatsapp boolean not null default true,
  ativo            boolean not null default true,
  ordem            int not null default 0,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists servicos_categoria_idx on servicos(categoria_id, ativo, ordem);

-- Grade de preços: comprimento × gramas (combos de mega hair)
create table if not exists grade_precos (
  id          uuid primary key default gen_random_uuid(),
  servico_id  uuid not null references servicos(id) on delete cascade,
  comprimento text not null,
  gramas      int  not null check (gramas > 0),
  preco       numeric(12,2) not null check (preco >= 0),
  unique (servico_id, comprimento, gramas)
);

-- Ajustes de preço: botões (ex.: tubos de tinta, comprimento do tratamento).
-- duracao_min, quando preenchida, é a duração TOTAL do serviço com o ajuste
-- (substitui servicos.duracao_min); quando nula, mantém a duração base.
create table if not exists ajustes (
  id          uuid primary key default gen_random_uuid(),
  servico_id  uuid not null references servicos(id) on delete cascade,
  rotulo      text not null,
  preco       numeric(12,2) not null check (preco >= 0),
  duracao_min int check (duracao_min is null or duracao_min between 5 and 1440),
  ordem       int not null default 0
);
create index if not exists ajustes_servico_idx on ajustes(servico_id, ordem);

-- ----------------------------------------------------------------- opcionais
create table if not exists opcionais (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  descricao   text,
  preco       numeric(12,2) not null default 0 check (preco >= 0),
  duracao_min int not null default 0 check (duracao_min between 0 and 1440),
  ativo       boolean not null default true,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Ajustes próprios de um opcional (ex.: coloração por tubo).
-- preco/duracao_min substituem os valores base do opcional.
create table if not exists opcional_ajustes (
  id          uuid primary key default gen_random_uuid(),
  opcional_id uuid not null references opcionais(id) on delete cascade,
  rotulo      text not null,
  preco       numeric(12,2) not null check (preco >= 0),
  duracao_min int not null default 0 check (duracao_min between 0 and 1440),
  ordem       int not null default 0
);
create index if not exists opcional_ajustes_idx on opcional_ajustes(opcional_id, ordem);

create table if not exists servico_opcionais (
  servico_id  uuid not null references servicos(id) on delete cascade,
  opcional_id uuid not null references opcionais(id) on delete cascade,
  ordem       int not null default 0,
  primary key (servico_id, opcional_id)
);

-- ------------------------------------------------------------------ clientes
create table if not exists clientes (
  id          uuid primary key default gen_random_uuid(),
  telefone    text not null unique,  -- só dígitos, com DDI 55 (ex.: 5514999999999)
  nome        text not null,
  observacoes text,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- -------------------------------------------------------------- agendamentos
create table if not exists agendamentos (
  id            uuid primary key default gen_random_uuid(),
  cliente_id    uuid not null references clientes(id) on delete restrict,
  servico_id    uuid not null references servicos(id) on delete restrict,
  inicio        timestamptz not null,
  duracao_min   int not null check (duracao_min between 5 and 1440),
  fim           timestamptz not null,          -- mantido por trigger
  periodo       tstzrange not null,            -- mantido por trigger
  preco_total   numeric(12,2) not null check (preco_total >= 0),
  sinal_valor   numeric(12,2) not null default 0 check (sinal_valor >= 0),
  sinal_status  text not null default 'nao_exigido'
                check (sinal_status in ('nao_exigido','aguardando','pago','simulado_pago')),
  status        text not null default 'confirmado'
                check (status in ('confirmado','aguardando_sinal','concluido','cancelado','remarcado')),
  canal         text not null default 'site' check (canal in ('site','whatsapp','admin')),
  snapshot      jsonb not null default '{}'::jsonb,
  avaliacao_id  uuid references agendamentos(id) on delete set null,
  legado        boolean not null default false,
  referencia_externa text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists agendamentos_inicio_idx on agendamentos(inicio);
create index if not exists agendamentos_cliente_idx on agendamentos(cliente_id, inicio desc);
create index if not exists agendamentos_status_idx on agendamentos(status, inicio);

-- Trigger: mantém fim/periodo coerentes com inicio + duracao_min.
create or replace function agendamentos_periodo() returns trigger as $$
begin
  new.fim := new.inicio + (new.duracao_min * interval '1 minute');
  new.periodo := tstzrange(new.inicio, new.fim, '[)');
  new.atualizado_em := now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists agendamentos_periodo_trg on agendamentos;
create trigger agendamentos_periodo_trg
  before insert or update of inicio, duracao_min on agendamentos
  for each row execute function agendamentos_periodo();

-- Anti-sobreposição: nenhum agendamento ativo pode ocupar o mesmo intervalo.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'agendamentos_sem_sobreposicao'
  ) then
    alter table agendamentos
      add constraint agendamentos_sem_sobreposicao
      exclude using gist (periodo with &&)
      where (status in ('confirmado','aguardando_sinal'));
  end if;
end $$;

create table if not exists agendamento_opcionais (
  id             uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  opcional_id    uuid references opcionais(id) on delete set null,
  nome           text not null,
  rotulo_ajuste  text,
  preco          numeric(12,2) not null check (preco >= 0),
  duracao_min    int not null default 0
);
create index if not exists agendamento_opcionais_idx on agendamento_opcionais(agendamento_id);

-- -------------------------------------------------------------------- fichas
create table if not exists fichas (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references clientes(id) on delete restrict,
  agendamento_id   uuid references agendamentos(id) on delete set null,
  servico_nome     text not null,
  detalhes         jsonb not null default '{}'::jsonb,
  foto_antes_url   text,
  foto_depois_url  text,
  consentimento_foto boolean not null default false,
  orientacoes      text,
  ciencia_em       timestamptz,
  garantia_ate     date,
  retorno_em       date,
  criado_em        timestamptz not null default now()
);
create index if not exists fichas_cliente_idx on fichas(cliente_id, criado_em desc);

-- ----------------------------------------------------------------- lembretes
create table if not exists lembretes (
  id             uuid primary key default gen_random_uuid(),
  cliente_id     uuid not null references clientes(id) on delete cascade,
  agendamento_id uuid references agendamentos(id) on delete cascade,
  ficha_id       uuid references fichas(id) on delete cascade,
  tipo           text not null check (tipo in ('confirmacao','lembrete_24h','lembrete_2h','retorno','pos_atendimento')),
  agendado_para  timestamptz not null,
  enviado_em     timestamptz,
  status         text not null default 'pendente'
                 check (status in ('pendente','enviado','simulado','falhou','cancelado')),
  mensagem       text,
  tentativas     int not null default 0,
  criado_em      timestamptz not null default now()
);
create index if not exists lembretes_fila_idx on lembretes(status, agendado_para);

-- ---------------------------------------------------------------- avaliações
create table if not exists avaliacoes (
  id             uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  cliente_id     uuid not null references clientes(id) on delete cascade,
  nota           int not null check (nota between 1 and 5),
  comentario     text,
  criado_em      timestamptz not null default now(),
  unique (agendamento_id)
);

-- ------------------------------------------------------------------- eventos
create table if not exists eventos (
  id         uuid primary key default gen_random_uuid(),
  tipo       text not null,
  referencia text,
  dados      jsonb not null default '{}'::jsonb,
  criado_em  timestamptz not null default now()
);
create index if not exists eventos_tipo_idx on eventos(tipo, criado_em desc);

-- -------------------------------------------------------------- configurações
create table if not exists configuracoes (
  chave         text primary key,
  valor         text not null,
  atualizado_em timestamptz not null default now()
);

-- --------------------------------------------------------- acesso da cliente
create table if not exists codigos_acesso (
  id         uuid primary key default gen_random_uuid(),
  telefone   text not null,
  codigo_hash text not null,
  expira_em  timestamptz not null,
  tentativas int not null default 0,
  usado_em   timestamptz,
  criado_em  timestamptz not null default now()
);
create index if not exists codigos_acesso_idx on codigos_acesso(telefone, criado_em desc);

create table if not exists sessoes_cliente (
  id         uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  token_hash text not null unique,
  expira_em  timestamptz not null,
  criado_em  timestamptz not null default now()
);

-- --------------------------------------------------------------------- admin
create table if not exists admin_usuarios (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique,
  senha_hash  text not null,
  trocar_senha boolean not null default true,
  criado_em   timestamptz not null default now()
);

create table if not exists sessoes_admin (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid not null references admin_usuarios(id) on delete cascade,
  token_hash text not null unique,
  expira_em  timestamptz not null,
  criado_em  timestamptz not null default now()
);

-- Redefinição de senha do painel por link: token de uso único, expiração
-- curta; no banco fica apenas o hash (sha256) do token, nunca o token.
create table if not exists admin_redefinicoes_senha (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid not null references admin_usuarios(id) on delete cascade,
  token_hash text not null unique,
  expira_em  timestamptz not null,
  usado_em   timestamptz,
  criado_em  timestamptz not null default now()
);
create index if not exists admin_redefinicoes_idx on admin_redefinicoes_senha(admin_id, criado_em desc);

-- ------------------------------------------------------------------ whatsapp
create table if not exists conversas_whatsapp (
  id          uuid primary key default gen_random_uuid(),
  telefone    text not null unique,
  estado      text not null default 'inicio',
  dados       jsonb not null default '{}'::jsonb,
  bot_pausado boolean not null default false,
  atualizado_em timestamptz not null default now()
);

-- ----------------------------------------------------------------- pagamentos
create table if not exists pagamentos (
  id             uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  provedor       text not null check (provedor in ('simulado','sumup')),
  referencia     text,
  valor          numeric(12,2) not null check (valor >= 0),
  status         text not null default 'pendente'
                 check (status in ('pendente','pago','falhou','expirado')),
  pix_copia_cola text,
  qr_code        text,
  dados          jsonb not null default '{}'::jsonb,
  criado_em      timestamptz not null default now(),
  pago_em        timestamptz
);
create index if not exists pagamentos_agendamento_idx on pagamentos(agendamento_id, criado_em desc);

-- ---------------------------------------------------- seeds de configurações
insert into configuracoes (chave, valor) values
  ('nome_salao', 'Carol Sol'),
  ('expediente_seg_sex', '09:00-19:00'),
  ('expediente_sab', '09:00-16:00'),
  ('expediente_dom', 'fechado'),
  ('slot_min', '30'),
  ('antecedencia_min', '60'),
  ('horizonte_dias', '30'),
  ('avaliacao_preco', '40'),
  ('avaliacao_duracao_min', '15'),
  ('retorno_antecedencia_dias', '7'),
  ('google_avaliacao_url', ''),
  ('whatsapp_modo', 'teste'),
  ('whatsapp_producao_aprovado', 'false'),
  ('whatsapp_numero_oficial', ''),
  ('politica_cancelamento',
   'Cancelamento ou remarcação com pelo menos 24 horas de antecedência: o sinal vira crédito para o próximo agendamento. Com menos de 24 horas, ou falta sem aviso, o sinal é retido para cobrir o horário reservado. O valor da avaliação (R$ 40) é abatido do serviço quando você fecha o procedimento.')
on conflict (chave) do nothing;

-- =====================================================================
-- LOJA Sol Hair Closet (Etapa 2) — produtos, variantes, estoque, pedidos,
-- cupons, favoritos, endereços e importação AliExpress.
-- Regras: preço sempre recalculado no servidor; dados do fornecedor
-- (link/número do pedido) existem só para o Admin e nunca vão à API pública.
-- =====================================================================

-- Cliente profissional (atacado): a Carol liga/desliga no painel.
alter table clientes add column if not exists profissional boolean not null default false;
alter table clientes add column if not exists email text;

-- ------------------------------------------------------- categorias da loja
create table if not exists loja_categorias (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  nome        text not null,
  descricao   text,
  foto_url    text,
  ordem       int  not null default 0,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- ------------------------------------------------------------------ produtos
create table if not exists loja_produtos (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  categoria_id uuid references loja_categorias(id) on delete set null,
  nome        text not null,
  descricao   text,
  preco       numeric(12,2) not null check (preco >= 0),
  preco_promocional numeric(12,2) check (preco_promocional is null or preco_promocional >= 0),
  fotos       jsonb not null default '[]'::jsonb,
  origem      text not null default 'fisico' check (origem in ('fisico','aliexpress')),
  status      text not null default 'rascunho'
              check (status in ('ativo','rascunho','esgotado','arquivado')),
  destaque    boolean not null default false,
  prazo_entrega_dias_min int check (prazo_entrega_dias_min is null or prazo_entrega_dias_min >= 0),
  prazo_entrega_dias_max int check (prazo_entrega_dias_max is null or prazo_entrega_dias_max >= 0),
  estoque     int not null default 0 check (estoque >= 0),
  atacado_preco numeric(12,2) check (atacado_preco is null or atacado_preco >= 0),
  atacado_qtd_min int check (atacado_qtd_min is null or atacado_qtd_min > 0),
  fornecedor_link text,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists loja_produtos_status_idx on loja_produtos(status, categoria_id, ordem);
create index if not exists loja_produtos_origem_idx on loja_produtos(origem, status);

-- ------------------------------------------------------------------ variantes
create table if not exists loja_variantes (
  id          uuid primary key default gen_random_uuid(),
  produto_id  uuid not null references loja_produtos(id) on delete cascade,
  nome        text not null,
  preco       numeric(12,2) check (preco is null or preco >= 0),
  estoque     int not null default 0 check (estoque >= 0),
  sku         text,
  ordem       int not null default 0,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists loja_variantes_produto_idx on loja_variantes(produto_id, ativo, ordem);

-- ------------------------------------------------------------ pedidos da loja
create sequence if not exists loja_pedido_numero_seq start with 1;

create table if not exists loja_pedidos (
  id          uuid primary key default gen_random_uuid(),
  numero      text not null unique,
  cliente_id  uuid not null references clientes(id) on delete restrict,
  status      text not null default 'novo'
              check (status in ('novo','aguardando_pagamento','pago','preparando','enviado','entregue','cancelado')),
  subtotal    numeric(12,2) not null check (subtotal >= 0),
  frete       numeric(12,2) not null default 0 check (frete >= 0),
  desconto_cupom numeric(12,2) not null default 0 check (desconto_cupom >= 0),
  desconto_pix   numeric(12,2) not null default 0 check (desconto_pix >= 0),
  total       numeric(12,2) not null check (total >= 0),
  metodo_pagamento text not null default 'pix',
  pagamento_status text not null default 'pendente'
              check (pagamento_status in ('pendente','pago','simulado_pago','falhou')),
  pix_copia_cola text,
  cupom_codigo text,
  endereco    jsonb not null default '{}'::jsonb,
  rastreio    text,
  fornecedor_link text,
  fornecedor_pedido text,
  checklist_compra jsonb not null default '{}'::jsonb,
  itens_snapshot jsonb not null default '[]'::jsonb,
  observacoes text,
  pago_em     timestamptz,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists loja_pedidos_cliente_idx on loja_pedidos(cliente_id, criado_em desc);
create index if not exists loja_pedidos_status_idx on loja_pedidos(status, criado_em desc);

create table if not exists loja_pedido_itens (
  id          uuid primary key default gen_random_uuid(),
  pedido_id   uuid not null references loja_pedidos(id) on delete cascade,
  produto_id  uuid references loja_produtos(id) on delete set null,
  variante_id uuid references loja_variantes(id) on delete set null,
  nome_snapshot text not null,
  variante_nome text,
  preco_unitario numeric(12,2) not null check (preco_unitario >= 0),
  quantidade  int not null check (quantidade > 0),
  subtotal    numeric(12,2) not null check (subtotal >= 0),
  origem      text not null default 'fisico' check (origem in ('fisico','aliexpress')),
  atacado_aplicado boolean not null default false,
  criado_em   timestamptz not null default now()
);
create index if not exists loja_pedido_itens_pedido_idx on loja_pedido_itens(pedido_id);

-- ------------------------------------------------------- movimentos de estoque
create table if not exists loja_estoque_movimentos (
  id          uuid primary key default gen_random_uuid(),
  produto_id  uuid not null references loja_produtos(id) on delete cascade,
  variante_id uuid references loja_variantes(id) on delete set null,
  pedido_id   uuid references loja_pedidos(id) on delete set null,
  tipo        text not null check (tipo in ('entrada','saida','reserva','liberacao','ajuste')),
  quantidade  int not null,
  estoque_antes int not null,
  estoque_depois int not null,
  motivo      text,
  criado_em   timestamptz not null default now()
);
create index if not exists loja_estoque_mov_produto_idx on loja_estoque_movimentos(produto_id, criado_em desc);

-- --------------------------------------------------------------------- cupons
create table if not exists loja_cupons (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  tipo        text not null default 'percentual' check (tipo in ('percentual','valor')),
  valor       numeric(12,2) not null check (valor > 0),
  minimo      numeric(12,2) not null default 0 check (minimo >= 0),
  validade    timestamptz,
  usos_max    int check (usos_max is null or usos_max > 0),
  usos        int not null default 0 check (usos >= 0),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- ------------------------------------------------------------ favoritos/endereços
create table if not exists loja_favoritos (
  cliente_id  uuid not null references clientes(id) on delete cascade,
  produto_id  uuid not null references loja_produtos(id) on delete cascade,
  criado_em   timestamptz not null default now(),
  primary key (cliente_id, produto_id)
);

create table if not exists loja_enderecos (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes(id) on delete cascade,
  rotulo      text,
  destinatario text not null,
  cep         text not null,
  rua         text not null,
  numero      text not null,
  complemento text,
  bairro      text not null,
  cidade      text not null,
  estado      text not null,
  padrao      boolean not null default false,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists loja_enderecos_cliente_idx on loja_enderecos(cliente_id, padrao desc);

-- ---------------------------------------------------------- importações AliExpress
create table if not exists loja_importacoes (
  id          uuid primary key default gen_random_uuid(),
  link        text not null,
  titulo_original text,
  titulo_pt   text,
  descricao_pt text,
  fotos       jsonb not null default '[]'::jsonb,
  custo       numeric(12,2) not null default 0 check (custo >= 0),
  frete       numeric(12,2) not null default 0 check (frete >= 0),
  imposto_pct numeric(6,2) not null default 20 check (imposto_pct >= 0),
  taxa_pagamento_pct numeric(6,2) not null default 5 check (taxa_pagamento_pct >= 0),
  margem_pct  numeric(6,2) not null default 40 check (margem_pct >= 0),
  preco_final numeric(12,2) not null default 0 check (preco_final >= 0),
  componentes jsonb not null default '{}'::jsonb,
  prazo_dias_min int not null default 15 check (prazo_dias_min >= 0),
  prazo_dias_max int not null default 25 check (prazo_dias_max >= 0),
  categoria_id uuid references loja_categorias(id) on delete set null,
  status      text not null default 'aguardando_revisao'
              check (status in ('aguardando_revisao','aprovado','publicado','recusado')),
  produto_id  uuid references loja_produtos(id) on delete set null,
  metadados   jsonb not null default '{}'::jsonb,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists loja_importacoes_status_idx on loja_importacoes(status, criado_em desc);

-- ------------------------------------------------- configurações da loja
insert into configuracoes (chave, valor) values
  ('loja_frete_fixo', '20'),
  ('loja_frete_gratis_acima', '299'),
  ('loja_pix_desconto_pct', '5'),
  ('loja_importacao_imposto_pct', '20'),
  ('loja_importacao_taxa_pct', '5'),
  ('loja_importacao_margem_pct', '40'),
  ('loja_prazo_fisico_dias', '2-5'),
  ('loja_prazo_importado_dias', '15-25')
on conflict (chave) do nothing;

-- =====================================================================
-- CURSOS Invisible Academy + PROJETO ELO (Etapa 3)
-- Regras: um login só (código WhatsApp) abre agendamentos+pedidos+cursos;
-- preço sempre recalculado no servidor; Pix simulado declarado;
-- conteúdo de aula paga só para matrícula ativa/concluída (preview livre);
-- certificado automático ao concluir 100% das aulas, com código único
-- de verificação pública e revogação pelo Admin.
-- Cupons: reaproveita loja_cupons com coluna `escopo`
-- (loja|curso|ambos) — decisão documentada no CONTRACT/README.
-- =====================================================================

-- Cupons com escopo (loja continua valendo só loja|ambos; cursos, curso|ambos)
alter table loja_cupons add column if not exists escopo text not null default 'loja';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'loja_cupons_escopo_check') then
    alter table loja_cupons add constraint loja_cupons_escopo_check
      check (escopo in ('loja','curso','ambos'));
  end if;
end $$;

-- ------------------------------------------------------------------- cursos
create table if not exists cursos (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  titulo      text not null,
  subtitulo   text,
  descricao   text,
  nivel       text not null default 'Iniciante',
  preco       numeric(12,2) not null check (preco >= 0),
  preco_promocional numeric(12,2) check (preco_promocional is null or preco_promocional >= 0),
  carga_horas numeric(6,1) not null default 0 check (carga_horas >= 0),
  foto_url    text,
  status      text not null default 'rascunho'
              check (status in ('ativo','rascunho','arquivado')),
  ordem       int not null default 0,
  kit_produto_id uuid references loja_produtos(id) on delete set null,
  kit_preco   numeric(12,2) check (kit_preco is null or kit_preco >= 0),
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists cursos_status_idx on cursos(status, ordem);

create table if not exists curso_modulos (
  id          uuid primary key default gen_random_uuid(),
  curso_id    uuid not null references cursos(id) on delete cascade,
  titulo      text not null,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists curso_modulos_curso_idx on curso_modulos(curso_id, ordem);

create table if not exists curso_aulas (
  id          uuid primary key default gen_random_uuid(),
  modulo_id   uuid not null references curso_modulos(id) on delete cascade,
  titulo      text not null,
  descricao   text,
  tipo        text not null default 'texto' check (tipo in ('video','texto')),
  video_url   text,
  conteudo_texto text,
  duracao_min int not null default 0 check (duracao_min >= 0),
  ordem       int not null default 0,
  gratuita_preview boolean not null default false,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists curso_aulas_modulo_idx on curso_aulas(modulo_id, ordem);

-- ---------------------------------------------------------------- matrículas
create table if not exists matriculas (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes(id) on delete restrict,
  curso_id    uuid not null references cursos(id) on delete restrict,
  status      text not null default 'aguardando_pagamento'
              check (status in ('aguardando_pagamento','ativa','concluida','cancelada')),
  preco_curso numeric(12,2) not null check (preco_curso >= 0),
  preco_kit   numeric(12,2) not null default 0 check (preco_kit >= 0),
  desconto_cupom numeric(12,2) not null default 0 check (desconto_cupom >= 0),
  valor_total numeric(12,2) not null check (valor_total >= 0),
  valor_pago  numeric(12,2) check (valor_pago is null or valor_pago >= 0),
  cupom_codigo text,
  com_kit     boolean not null default false,
  pedido_kit_id uuid references loja_pedidos(id) on delete set null,
  pix_copia_cola text,
  iniciada_em timestamptz not null default now(),
  paga_em     timestamptz,
  concluida_em timestamptz,
  atualizado_em timestamptz not null default now()
);
create index if not exists matriculas_cliente_idx on matriculas(cliente_id, iniciada_em desc);
create index if not exists matriculas_curso_idx on matriculas(curso_id, status);
-- Uma matrícula viva por aluna+curso (cancelada libera nova matrícula).
create unique index if not exists matriculas_viva_unica
  on matriculas(cliente_id, curso_id)
  where (status in ('aguardando_pagamento','ativa','concluida'));

create table if not exists aula_progresso (
  id          uuid primary key default gen_random_uuid(),
  matricula_id uuid not null references matriculas(id) on delete cascade,
  aula_id     uuid not null references curso_aulas(id) on delete cascade,
  concluida_em timestamptz,
  posicao_segundos int not null default 0 check (posicao_segundos >= 0),
  atualizado_em timestamptz not null default now(),
  unique (matricula_id, aula_id)
);
create index if not exists aula_progresso_matricula_idx on aula_progresso(matricula_id);

create table if not exists certificados (
  id          uuid primary key default gen_random_uuid(),
  matricula_id uuid not null unique references matriculas(id) on delete cascade,
  codigo      text not null unique,
  nome_aluna  text not null,
  curso_titulo text not null,
  carga_horas numeric(6,1) not null default 0,
  emitido_em  timestamptz not null default now(),
  revogado_em timestamptz,
  revogado_motivo text
);
create index if not exists certificados_codigo_idx on certificados(codigo);

-- ---------------------------------------------------------------- Projeto Elo
create sequence if not exists elo_doacao_numero_seq start with 1;
create sequence if not exists elo_solicitacao_numero_seq start with 1;

create table if not exists elo_doacoes (
  id          uuid primary key default gen_random_uuid(),
  protocolo   text not null unique,
  tipo        text not null check (tipo in ('cabelo','peruca','produto','dinheiro')),
  doadora_nome text not null,
  doadora_whatsapp text not null,
  doadora_email text,
  descricao   text,
  foto_url    text,
  status      text not null default 'recebida'
              check (status in ('recebida','em_triagem','aprovada','em_preparo','entregue','recusada')),
  observacoes text,
  cliente_id  uuid references clientes(id) on delete set null,
  criada_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists elo_doacoes_status_idx on elo_doacoes(status, criada_em desc);
create index if not exists elo_doacoes_whatsapp_idx on elo_doacoes(doadora_whatsapp);

create table if not exists elo_solicitacoes (
  id          uuid primary key default gen_random_uuid(),
  protocolo   text not null unique,
  nome        text not null,
  whatsapp    text not null,
  email       text,
  necessidade text not null,
  status      text not null default 'recebida'
              check (status in ('recebida','em_analise','aprovada','atendida','recusada')),
  observacoes text,
  cliente_id  uuid references clientes(id) on delete set null,
  criada_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists elo_solicitacoes_status_idx on elo_solicitacoes(status, criada_em desc);
create index if not exists elo_solicitacoes_whatsapp_idx on elo_solicitacoes(whatsapp);

-- Transparência: uma linha por mês (AAAA-MM) com os números acumulados
-- exibidos na página pública. A página mostra a linha mais recente;
-- o Admin edita os números do mês atual (upsert). Seed com os números
-- públicos atuais do projeto (850+ perucas, 1200+ mulheres, 45 parceiros).
create table if not exists elo_transparencia (
  id          uuid primary key default gen_random_uuid(),
  mes         text not null unique,
  perucas_entregues int not null default 0 check (perucas_entregues >= 0),
  mulheres_atendidas int not null default 0 check (mulheres_atendidas >= 0),
  parceiros   int not null default 0 check (parceiros >= 0),
  atualizado_em timestamptz not null default now()
);

insert into elo_transparencia (mes, perucas_entregues, mulheres_atendidas, parceiros)
values ('2026-12', 850, 1200, 45)
on conflict (mes) do nothing;

insert into configuracoes (chave, valor) values
  ('cursos_pix_simulado_aviso', 'Pagamento de teste: nenhum dinheiro real é movimentado nesta fase.'),
  ('elo_whatsapp_contato', '')
on conflict (chave) do nothing;

-- =====================================================================
-- RECEITA DO SALÃO (Etapa 4) — plano de manutenção (assinatura simulada),
-- pacotes fechados, lista de espera automática, produto na confirmação,
-- combos com material da loja e atacado B2B com aprovação.
-- Regras: preço sempre recalculado no servidor; crédito/saldo cobrem o
-- preço-base do serviço (sem sinal); desconto do plano incide nos extras
-- (opcionais); cobrança recorrente SIMULADA nesta fase (Pix simulado da
-- 1ª mensalidade e das renovações; SumUp recorrente real é ativação
-- futura com aval). Cancelar devolve crédito/saldo ao ciclo/compra.
-- =====================================================================

-- Atacado B2B: solicitação → aprovação da Carol → profissional=true libera preço.
alter table clientes add column if not exists atacado_status text not null default 'nenhum';
alter table clientes add column if not exists atacado_mensagem text;
alter table clientes add column if not exists atacado_solicitado_em timestamptz;
alter table clientes add column if not exists atacado_decidido_em timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clientes_atacado_status_check') then
    alter table clientes add constraint clientes_atacado_status_check
      check (atacado_status in ('nenhum','solicitado','aprovado','recusado'));
  end if;
end $$;

-- Combo com material da loja: vínculo editável no cadastro do serviço.
-- Ao concluir o atendimento, baixa o estoque do produto/variante vinculado.
alter table servicos add column if not exists material_produto_id uuid references loja_produtos(id) on delete set null;
alter table servicos add column if not exists material_variante_id uuid references loja_variantes(id) on delete set null;
alter table servicos add column if not exists material_qtd int not null default 1;

-- Produto de cuidado oferecido na confirmação do agendamento (mapeamento
-- serviço → produtos, editável no painel; padrão mega hair → óleo/shampoo).
create table if not exists servico_produtos_recomendados (
  servico_id  uuid not null references servicos(id) on delete cascade,
  produto_id  uuid not null references loja_produtos(id) on delete cascade,
  ordem       int not null default 0,
  ativo       boolean not null default true,
  primary key (servico_id, produto_id)
);
create index if not exists servico_produtos_recomendados_idx
  on servico_produtos_recomendados(servico_id, ativo, ordem);

-- ------------------------------------------------- plano de manutenção
create table if not exists planos_manutencao (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  descricao   text,
  mensalidade numeric(12,2) not null check (mensalidade >= 0),
  desconto_extras_pct numeric(6,2) not null default 0 check (desconto_extras_pct >= 0 and desconto_extras_pct <= 90),
  ativo       boolean not null default true,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Serviços inclusos no plano: créditos por ciclo mensal (ex.: 1 manutenção/mês).
create table if not exists plano_servicos_inclusos (
  plano_id    uuid not null references planos_manutencao(id) on delete cascade,
  servico_id  uuid not null references servicos(id) on delete cascade,
  quantidade_mes int not null default 1 check (quantidade_mes > 0),
  ordem       int not null default 0,
  primary key (plano_id, servico_id)
);

create table if not exists assinaturas (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes(id) on delete restrict,
  plano_id    uuid not null references planos_manutencao(id) on delete restrict,
  status      text not null default 'aguardando_pagamento'
              check (status in ('aguardando_pagamento','ativa','pausada','cancelada','inadimplente')),
  ciclo_inicio date,
  proximo_vencimento timestamptz,
  pix_copia_cola text,
  criada_em   timestamptz not null default now(),
  ativada_em  timestamptz,
  atualizado_em timestamptz not null default now()
);
create index if not exists assinaturas_cliente_idx on assinaturas(cliente_id, criada_em desc);
create index if not exists assinaturas_status_idx on assinaturas(status, proximo_vencimento);
-- Uma assinatura viva por cliente+plano.
create unique index if not exists assinaturas_viva_unica
  on assinaturas(cliente_id, plano_id)
  where (status in ('aguardando_pagamento','ativa','pausada','inadimplente'));

-- Créditos do ciclo: total x usados por serviço incluso.
create table if not exists assinatura_creditos (
  id          uuid primary key default gen_random_uuid(),
  assinatura_id uuid not null references assinaturas(id) on delete cascade,
  servico_id  uuid not null references servicos(id) on delete restrict,
  ciclo_ref   text not null,  -- data de início do ciclo (AAAA-MM-DD)
  quantidade_total int not null check (quantidade_total > 0),
  quantidade_usada int not null default 0 check (quantidade_usada >= 0),
  criado_em   timestamptz not null default now(),
  unique (assinatura_id, servico_id, ciclo_ref)
);
create index if not exists assinatura_creditos_idx on assinatura_creditos(assinatura_id, ciclo_ref);

-- Faturas da recorrência simulada (1ª mensalidade + renovações mensais).
create table if not exists assinatura_faturas (
  id          uuid primary key default gen_random_uuid(),
  assinatura_id uuid not null references assinaturas(id) on delete cascade,
  ciclo_ref   text not null,
  valor       numeric(12,2) not null check (valor >= 0),
  status      text not null default 'pendente'
              check (status in ('pendente','simulado_pago','pago','inadimplente','cancelada')),
  pix_copia_cola text,
  vencimento  timestamptz not null,
  pago_em     timestamptz,
  criado_em   timestamptz not null default now(),
  unique (assinatura_id, ciclo_ref)
);
create index if not exists assinatura_faturas_idx on assinatura_faturas(assinatura_id, criado_em desc);

-- ------------------------------------------------------ pacotes fechados
create table if not exists pacotes (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  descricao   text,
  preco_fechado numeric(12,2) not null check (preco_fechado >= 0),
  validade_dias int not null default 180 check (validade_dias > 0),
  ativo       boolean not null default true,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists pacote_itens (
  pacote_id   uuid not null references pacotes(id) on delete cascade,
  servico_id  uuid not null references servicos(id) on delete cascade,
  quantidade  int not null check (quantidade > 0),
  ordem       int not null default 0,
  primary key (pacote_id, servico_id)
);

create table if not exists pacote_compras (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes(id) on delete restrict,
  pacote_id   uuid not null references pacotes(id) on delete restrict,
  status      text not null default 'aguardando_pagamento'
              check (status in ('aguardando_pagamento','ativa','esgotada','expirada','cancelada')),
  preco_pago  numeric(12,2) not null check (preco_pago >= 0),
  pix_copia_cola text,
  comprada_em timestamptz not null default now(),
  pago_em     timestamptz,
  validade_ate timestamptz,
  atualizado_em timestamptz not null default now()
);
create index if not exists pacote_compras_cliente_idx on pacote_compras(cliente_id, comprada_em desc);

create table if not exists pacote_saldos (
  id          uuid primary key default gen_random_uuid(),
  compra_id   uuid not null references pacote_compras(id) on delete cascade,
  servico_id  uuid not null references servicos(id) on delete restrict,
  quantidade_total int not null check (quantidade_total > 0),
  quantidade_usada int not null default 0 check (quantidade_usada >= 0),
  unique (compra_id, servico_id)
);
create index if not exists pacote_saldos_idx on pacote_saldos(compra_id);

-- --------------------------------------------------- lista de espera
create table if not exists lista_espera (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes(id) on delete cascade,
  servico_id  uuid not null references servicos(id) on delete restrict,
  selecao     jsonb not null default '{}'::jsonb,  -- {grade, ajuste_id, opcionais}
  periodo_preferencia text not null default 'qualquer'
              check (periodo_preferencia in ('manha','tarde','noite','qualquer')),
  data_preferencia date,
  status      text not null default 'aguardando'
              check (status in ('aguardando','ofertada','aceita','expirada','cancelada')),
  criada_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists lista_espera_fila_idx on lista_espera(status, servico_id, criada_em);

create table if not exists espera_ofertas (
  id          uuid primary key default gen_random_uuid(),
  espera_id   uuid not null references lista_espera(id) on delete cascade,
  agendamento_liberado_id uuid references agendamentos(id) on delete set null,
  inicio      timestamptz not null,
  duracao_min int not null check (duracao_min > 0),
  expira_em   timestamptz not null,
  status      text not null default 'pendente'
              check (status in ('pendente','aceita','expirada','recusada')),
  agendamento_id uuid references agendamentos(id) on delete set null,
  mensagem    text,
  criada_em   timestamptz not null default now(),
  respondida_em timestamptz
);
create index if not exists espera_ofertas_idx on espera_ofertas(espera_id, criada_em desc);
create index if not exists espera_ofertas_pendentes_idx on espera_ofertas(status, expira_em);

-- Vínculo agendamento → benefício usado (rastreio além do snapshot).
alter table agendamentos add column if not exists assinatura_credito_id uuid references assinatura_creditos(id) on delete set null;
alter table agendamentos add column if not exists pacote_saldo_id uuid references pacote_saldos(id) on delete set null;

insert into configuracoes (chave, valor) values
  ('receita_pix_simulado_aviso', 'Assinaturas e pacotes em ambiente de teste: Pix simulado, nenhum dinheiro real é movimentado. A cobrança recorrente real (SumUp) entra na ativação com aval.'),
  ('espera_oferta_horas', '2')
on conflict (chave) do nothing;
